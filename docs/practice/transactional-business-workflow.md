---
title: 高一致性业务工作流：事务、幂等、并发与补偿
description: 主单、明细、扣减、流水和外部通知，哪一步没兜住都会留下烂摊子。这篇讲事务、幂等键、条件更新和补偿各自守住什么。
---

# 高一致性业务工作流：事务、幂等、并发与补偿

用户点了提交，页面转圈十秒，最后提示失败。可财务报表里，这张单已经存在了。

另一头，用户连点两下，库里多出两张一模一样的单。两个请求同时扣减同一个账户，余额被扣成了负数。

一次提交要写主单、存明细、扣余额、记流水，提交之后还要通知外部系统。任何一步没兜住，就会留下对不上的数据。

::: info 关于示例
基于真实项目整理，代码已简化脱敏。文中的类名、表名、字段、业务编号、路由和状态均为教学示例，不对应真实系统。
:::

## 先在 ATM 上把概念过一遍

在 ATM 上取 500 元，银行要同时完成几件事：吐出现金、扣减余额、记一笔流水。这背后正好对应几个核心概念：

| 场景 | 概念 | 白话解释 |
| --- | --- | --- |
| 吐钞、扣款、记流水要一起完成，不能钱吐了余额没扣 | **事务** | 多次写入捆成一组，要么全成功，要么全撤销 |
| 你按了一次“确认”，网络卡了又按一次，只能取一次钱 | **幂等** | 同一请求重复提交多次，也只产生一次业务结果 |
| 两张卡同时从一个账户取钱，余额不能变成负数 | **条件更新 / 行锁** | 检查和扣减必须是一个不可分割的动作 |
| 取完钱要给你发短信，短信系统故障也不能丢 | **outbox** | 先在本地库记一条“待发送任务”，提交后由后台发送 |
| 机器显示“交易超时”，不知道扣没扣钱 | **结果未知** | 先查流水确认，而不是马上再取一次 |
| 发现多扣了，银行会“冲正”退回，而不是删掉原记录 | **补偿** | 动作不能删，就再记一笔反向的抵消 |

这六个词后面会反复出现。事务、幂等键和条件更新守住本地数据库，outbox 和补偿处理跨系统的事。

## 一条提交链路，和它要守住的四条保证

一条典型的提交链路分七步。先接收客户端生成的请求编号，再检查这个请求是否处理过。然后创建主单、循环保存明细、扣减可用资源、记录变化流水。全部完成后，通知另一个系统继续处理。

四条业务保证，各自有最直接的技术保护：

- 同一请求只生成一次结果：幂等键加数据库唯一约束。
- 主单、明细、扣减和流水一起成功：本地数据库事务。
- 可用资源不能被扣成负数：条件更新或行锁。
- 外部通知不因进程崩溃而丢失：outbox 加重试。

```text
收到请求
   │
   ▼
检查幂等键 ── 已处理 ──▶ 返回第一次结果
   │ 未处理
   ▼
开启事务 → 锁定资源 → 写主单/明细/流水/outbox
   │
   ├── 任一步失败 ──▶ 回滚
   │
   └── 全部成功 ────▶ 提交 → 后台发送外部通知
```

数据库事务只保护本地数据库。短信、消息队列、支付、第三方 HTTP 都不受本地 rollback() 控制，所以要放到提交之后。

## 幂等键：连点两下只出一张单

网络慢的时候，用户连点两次提交，或者客户端超时后自动重试。数据库里就出现了两张相同的单。

原因通常是代码写了「先查这个请求编号在不在，不在再插入」。两个请求同时到达，都查到不存在，然后都插入了。

真正的最后防线是唯一索引（表名和字段均为虚构）：

```sql
CREATE UNIQUE INDEX ux_demo_order_request
ON demo_order(source_key, operation_type, request_no);
```

应用代码里的「查询是否已存在」只用来返回友好的结果。并发情况下，唯一索引才说了算。

同一个幂等键还要保存一份请求指纹：把真正影响结果的参数做一次稳定的摘要。编号相同、指纹不同，说明有人用同一个编号提交了不同内容。这时要返回「请求编号已被其他参数使用」，不能复用旧结果。

```php
function canonicalize($value)
{
    if (!is_array($value)) {
        return $value;
    }
    if ($value !== array_values($value)) {
        ksort($value);
    }
    foreach ($value as $key => $item) {
        $value[$key] = canonicalize($item);
    }
    return $value;
}

function makeFingerprint(array $command)
{
    $data = array(
        'account_id' => (string) $command['account_id'],
        'quantity' => (int) $command['quantity'],
        'items' => array_values($command['items']),
    );
    $json = json_encode(canonicalize($data));
    if ($json === false) {
        throw new RuntimeException('Cannot encode request fingerprint');
    }

    return hash('sha256', $json);
}
```

canonicalize 把关联数组的键排好序，保证同样的内容总能生成同样的摘要。别把当前时间、随机追踪号这类每次都会变的字段放进指纹。

客户端超时重试时，必须复用同一个 request_no。幂等键建议带上业务范围：(source_key, operation_type, request_no)。服务端要保存请求指纹、处理状态、第一次生成的业务编号，以及能安全重放的响应摘要。

## 事务：要么全部成功，要么全部撤销

### 失败一律抛异常，别手写回滚

新增一个校验分支，你直接 return false，忘了回滚。或者回滚之后代码继续往下走，又执行了 commit()。接口说失败，数据库里的数据其实已经写进去了。

约定是：事务里的业务失败一律抛异常，由事务方法负责回滚。

```php
<?php
function rollbackOrThrow($db, Throwable $workError)
{
    try {
        $rolledBack = $db->rollback();
    } catch (Throwable $rollbackError) {
        throw new RuntimeException(
            'Rollback failed: ' . $rollbackError->getMessage(),
            0,
            $workError
        );
    }
    if (!$rolledBack) {
        throw new RuntimeException('Rollback failed', 0, $workError);
    }
    throw $workError;
}
```

### 提交异常要单独处理

事务执行器把「业务异常」和「提交异常」分开处理：

```php
<?php
class CommitOutcomeUnknown extends RuntimeException {}

class TransactionRunner
{
    private $db;
    public function __construct($db)
    {
        $this->db = $db;
    }
    public function run(callable $work)
    {
        if (!$this->db->transaction()) {
            throw new RuntimeException('Cannot start transaction');
        }
        try {
            $result = $work();
        } catch (Throwable $e) {
            rollbackOrThrow($this->db, $e);
        }

        try {
            $committed = $this->db->commit();
        } catch (Throwable $e) {
            throw new CommitOutcomeUnknown('Commit result is unknown', 0, $e);
        }

        if (!$committed) {
            throw new CommitOutcomeUnknown('Commit result is unknown');
        }

        return $result;
    }
}
```

约定很明确：事务中的业务失败就抛异常并回滚。commit() 本身报错时，结果可能已经提交，也可能没有。所以不能再假装回滚成功，上层要用原来的幂等键查询最终结果。

另外，不要在事务闭包里 return false。管理器可能把它当成正常结果，然后提交。

### 一笔单的完整编排

先校验输入：

```php
<?php
function normalizeDemoCommand(array $command)
{
    $quantity = filter_var($command['quantity'] ?? null, FILTER_VALIDATE_INT);
    if ($quantity === false || $quantity <= 0) {
        throw new DomainException('数量必须是正整数');
    }
    if (empty($command['items']) || !is_array($command['items'])) {
        throw new DomainException('明细不能为空');
    }
    $command['quantity'] = $quantity;
    return $command;
}
```

输入通过后，进入事务编排：

```php
<?php
class SubmitDemoOrder
{
    private $tx, $requests, $accounts, $orders, $ledger, $outbox;
    public function submit(array $command)
    {
        $command = normalizeDemoCommand($command);
        $fingerprint = makeFingerprint($command);
        return $this->tx->run(function () use ($command, $fingerprint) {
            $request = $this->requests->claimOrLoad(
                $command['source_key'], $command['operation_type'],
                $command['request_no'], $fingerprint
            );
            if (!$request->hasSameFingerprint($fingerprint)) {
                throw new DomainException('请求编号与参数不匹配');
            }
            if ($request->isCompleted()) {
                return $request->result();
            }
            $account = $this->accounts->findForUpdate($command['account_id']);
            if ($account->available() < $command['quantity']) {
                throw new DomainException('可用资源不足');
            }
            $order = $this->orders->insertMain($command);
            foreach ($command['items'] as $index => $item) {
                $this->orders->insertDetail($order->id(), $index, $item);
            }
            $this->accounts->decrease($account->id(), $command['quantity']);
            $this->ledger->appendDecrease($order, $command['quantity']);
            $this->outbox->add('demo_order.created', $order->id());
            $result = array('order_no' => $order->number());
            $this->requests->complete($request->id(), $result);
            return $result;
        });
    }
}
```

这段代码最重要的不是类名，是顺序。先占用或读取幂等键，再锁定要修改的资源。主单、明细、扣减、流水和 outbox 一起写，全部成功后才提交。外部通知不在这个事务里发送。

claimOrLoad() 必须由数据库锁、原子插入或数据库提供的 upsert 实现。普通的「先查再插」守不住。

事务里放：幂等记录、主单和明细、余额或库存的修改、业务流水、outbox 记录。事务外放：HTTP 请求、短信邮件推送、文件上传、报表生成、大量计算、等待用户操作。事务越短，锁冲突和死锁通常越少。

## 并发扣减、第三方调用和结果未知

### 两个请求同时扣减，余额成了负数

同一个账户的两个请求几乎同时到达，都读到余额 5，都扣了 3，最后余额是 -1。

「读取余额 → 判断够不够 → 写回新余额」之间有空隙，两个请求都钻了进来。

单行资源的扣减，直接用条件更新，把检查与修改合成一个原子动作：

```sql
UPDATE demo_account
SET available_units = available_units - :units
WHERE account_id = :account_id
  AND :units > 0
  AND available_units >= :units;
```

服务层先拒绝非正整数，SQL 再用 :units > 0 做最后一道防线。受影响行数为 0，就表示参数无效、资源不足或记录不存在。

如果必须读取多行后再计算，就用 SELECT ... FOR UPDATE，或者当前数据库的等价行锁语法。所有事务按相同的顺序锁资源，可以减少死锁。更多并发原理见 [并发与限流](/backend/concurrency)。

### 事务里调第三方接口，锁一直等着

第三方接口偶尔变慢，下单接口跟着变慢，数据库连接被占满。更糟的是，第三方调用成功了，本地事务却回滚了，两边数据对不上。

事务里调网络接口，锁会一直等着网络返回。远端的操作也不受本地 rollback() 控制。

修法是事务里只写一条 outbox 记录，提交之后由后台任务发送：

```php
<?php
foreach ($outbox->takePending(50) as $event) {
    try {
        $client->send($event->stableKey(), $event->payload());
        $outbox->markSent($event->id());
    } catch (TemporaryException $e) {
        $outbox->scheduleRetry($event->id());
    }
}
```

stableKey() 每次重试都返回同一个外部请求号。后台任务可能会重复执行，所以外部接收方也要按这个键去重。

### 提交结果未知，别换个编号重做

数据库提交时连接断开，程序收到一个异常。代码以为失败了，生成新的请求编号又提交一次，结果库里出现两份。

提交时连接断开，调用方只看到异常。数据库可能已经提交成功，也可能没有。

不要换新的请求编号重做，用原来的幂等键去查。已完成就返回第一次的结果，仍在处理中就返回 PROCESSING，明确不存在才允许重新执行。

### 外部调用超时，不能当成失败

调支付渠道超时了，代码把订单标记为「支付失败」。用户重新支付，结果被扣了两次钱。

超时可能是请求根本没到，也可能是对方已经处理成功、只是响应丢在回来的路上。超时意味着「不知道」，而不是「失败」。

```text
超时 → 保持待确认 → 用相同外部请求号查询
                    ├── 成功：更新为成功
                    ├── 明确失败：进入失败或补偿
                    └── 仍未知：退避重试或转人工
```

不要在超时后立即生成新的外部请求号，再次扣款或扣资源。页面上要能区分「失败」和「处理中」。

## 撤销用反向流水，别删原记录

用户撤销订单后，原来的扣减流水被删除了。后来对账发现资源数量对不上，却找不到任何记录说明发生过什么。

用反向流水补偿。原流水是 DECREASE 3，补偿时追加一条 INCREASE 3，并记录原操作的编号。原始流水保留，审计链条完整。

补偿本身也要有唯一键，比如：

```text
(original_operation_id, compensation_type)
```

这样重复点击「撤销」，也不会返还两次。

定时任务还要查找长时间停在 PROCESSING 或 PENDING_EXTERNAL 状态的记录。用稳定的外部请求号查询事实，再通过正常的业务方法推进状态。无法自动判断的转人工处理，不能直接批量改成成功。

这些场景都值得写成测试：正常提交、明细保存失败时全部回滚、同一个键重复请求只生效一次。同一个键用不同参数要返回冲突，两个请求同时扣减不能低于下限。提交成功但响应丢失时，同键重试能取回第一次结果。外部超时保持待确认，重复补偿只返还一次。

这套方法有成本。每笔写操作要多几次查询，多几张记录表。只有涉及钱、库存、单据这类不能出错的地方，才值得上全套。

高一致性不是保证系统永远不失败，而是失败之后仍然能回答三个问题：已经写入了什么？能不能安全重试？下一步该继续还是补偿？

先把事务、幂等键和数据库约束做好，再逐步加入 outbox、对账和补偿。旧的 PHP 系统也能拥有清晰、可恢复的业务流程。

## 出问题先看这几处

- 同一请求出现两份结果：先看幂等键的唯一索引在不在，再看 claimOrLoad() 是不是普通的先查再插。
- 余额或库存被扣成负数：看扣减 SQL 有没有带条件，事务里是不是先读后无条件覆盖。
- 接口说失败、数据却写进去了：看失败分支是不是手写回滚，或者回滚后还执行了 commit。
- 外部系统重复收到通知：看 stableKey() 每次调用是否稳定，接收方有没有按它去重。
- 撤销后账对不上：看是不是删了原始流水，补偿记录有没有关联原操作编号。

## 想接着看

- [消息队列与异步任务](/backend/message-queue)：outbox 之后的可靠投递
- [并发与限流](/backend/concurrency)：竞态与条件更新
- [跨端 API 契约](/practice/cross-client-api-contract)：客户端怎样传递幂等键
