---
title: 数据库索引与事务
description: 索引是排好序的电话簿，事务让一组修改同生共死。这篇讲清索引为什么失效、深分页怎么翻、重复数据怎么防。
---

# 数据库索引与事务

后台列表页又慢了。三个月前 200 毫秒能出来，现在翻到第 100 页要等三秒。

用户表里还多出两个同名账号。代码里明明先查了“用户名是否存在”，检查写了，就是没挡住。

再后来，日志里偶尔冒出 `Deadlock found when trying to get lock`。重启能好，过几天又来。

前一个是索引，后两个是并发。数据库这些事，绕不开这两样。

## 索引就是一本排好序的电话簿

没有索引，查数据就像在一堆没排序的名片里找人，只能一张张翻。索引是把数据按某个字段排好序，另存一份目录，找的时候能直接定位。

组合索引更像电话簿：先按姓排，姓一样的再按名排。

```text
索引 (last_name, first_name)

王 · 芳
王 · 磊
张 · 伟
张 · 静
```

这本电话簿能干什么，一看就明白：

- 找“姓张的人”，很快，直接翻到“张”。
- 找“张伟”，也快，先到“张”，再往里找“伟”。
- 找“名叫伟的人”，没法用索引。“伟”散在各个姓下面，只能从头翻到尾。

这就是**最左前缀原则**：组合索引只能从最左边的字段开始，连续地用。设计时一般把等值查询的字段放前面，范围和排序的字段放后面：

```sql
SELECT id, title, created_at
FROM articles
WHERE author_id = ? AND status = ?
ORDER BY created_at DESC
LIMIT 20;

-- 对应的索引：两个等值条件在前，排序字段在后
CREATE INDEX idx_articles_author_status_created
  ON articles (author_id, status, created_at);
```

索引不是越多越好。每个索引都占空间，每次写入都要同步维护。只为真实存在的查询建。

## 用 EXPLAIN 看它怎么执行

在查询前面加 `EXPLAIN`，数据库会把执行计划告诉你：

```sql
EXPLAIN SELECT id, title FROM articles WHERE author_id = 42 AND status = 'published';
```

重点看四列：`type`、`key`、`rows`、`Extra`。

| 列 | 关注什么 |
| --- | --- |
| `type` | `ALL` 是全表扫描，通常是问题所在；`ref`、`range` 较好 |
| `key` | 实际用到的索引，`NULL` 说明没走上索引 |
| `rows` | 预计扫描行数，远大于返回行数说明索引不够好 |
| `Extra` | `Using filesort`、`Using temporary` 通常还有优化空间 |

测的时候，用接近真实数据量的数据。表里只有一百行，数据库可能觉得全表扫描更快，你测了也没参考价值。

EXPLAIN 里 `key` 是 `NULL`，先别急着重建索引。下面这些写法会让索引失效：

```sql
-- ❌ 在索引字段上使用函数：目录里存的是原值，不是计算后的值
SELECT * FROM orders WHERE DATE(created_at) = '2026-10-23';
-- ✅ 改成范围查询
SELECT * FROM orders WHERE created_at >= '2026-10-23' AND created_at < '2026-10-24';

-- ❌ 隐式类型转换：phone 是字符串，却用数字去比较
SELECT * FROM users WHERE phone = 13800000000;
-- ✅ 类型一致
SELECT * FROM users WHERE phone = '13800000000';

-- ❌ 以通配符开头的模糊查询：不知道从目录的哪里开始找
SELECT * FROM articles WHERE title LIKE '%缓存%';
-- ✅ 前缀匹配可以用索引；真正的全文搜索交给全文索引或搜索引擎
SELECT * FROM articles WHERE title LIKE '缓存%';
```

还有几种情况：跳过了组合索引最左边的字段；`OR` 连接的条件里有字段没索引。改完查询，用 `EXPLAIN` 再看一眼 `key` 和 `rows`。慢查询日志开着，定期翻一翻。

## 列表页慢，通常是两件事

**N+1 查询。** 文章列表要等好几秒，单篇却很快。慢查询日志里，同一条 `SELECT * FROM users WHERE id = ?` 出现几十上百次。

```js
const articles = await db.query('SELECT * FROM articles LIMIT 20')
for (const article of articles) {
  // ❌ 每篇文章查一次作者：1 次 + 20 次 = 21 次查询
  article.author = await db.query('SELECT * FROM users WHERE id = ?', [article.author_id])
}
```

查询次数随列表长度线性增长。每次都有网络往返、解析、执行的开销，单次很快，加几十次就很慢。

把作者一次查出来，在内存里组装：

```js
const articles = await db.query('SELECT * FROM articles LIMIT 20')
const authorIds = [...new Set(articles.map((a) => a.author_id))]
const authors = await db.query('SELECT * FROM users WHERE id IN (?)', [authorIds])
const authorById = new Map(authors.map((u) => [u.id, u]))
articles.forEach((a) => {
  a.author = authorById.get(a.author_id)
})
// 无论列表多长，都只有 2 次查询
```

用 ORM 的话，用它提供的预加载，`include`、`with`、`preload` 都行，本质是同一件事。

**深分页。** 后台列表翻到第 5000 页，一个查询要好几秒。

```sql
SELECT * FROM logs ORDER BY id DESC LIMIT 20 OFFSET 100000;
```

`OFFSET 100000` 的意思是，数据库先找出前 100020 行，再丢掉前 100000 行。页码越大，白干的越多。

换成“从上一页最后一条的位置往后查”：

```sql
-- 上一页最后一条记录的 id 是 873452
SELECT * FROM logs WHERE id < 873452 ORDER BY id DESC LIMIT 20;
```

这就是游标分页，也叫 keyset 分页。它能直接靠索引定位，翻多深都一样快。代价是不能跳到“第 5000 页”，适合“下一页”“加载更多”这类交互。

## 先查再插，挡不住重复

注册时先查“用户名是否存在”，不存在才插入。数据库里还是出现两个同名用户。

```js
const exists = await db.query('SELECT 1 FROM users WHERE username = ?', [name])
if (!exists.length) {
  await db.query('INSERT INTO users (username) VALUES (?)', [name]) // ❌ 两个请求可能同时走到这里
}
```

两个请求同时到，都查到“不存在”，然后都插了。“查”和“插”之间有空隙，并发请求正好钻进来。

让数据库来保证唯一。加唯一约束，插入冲突时处理错误：

```sql
ALTER TABLE users ADD UNIQUE KEY uk_users_username (username);
```

```js
try {
  await db.query('INSERT INTO users (username) VALUES (?)', [name])
} catch (err) {
  if (err.code === 'ER_DUP_ENTRY') throw new ConflictError('用户名已被占用')
  throw err
}
```

所有“必须唯一”的规则都一样：用户名、手机号、订单号、幂等键。应用层的检查只用来提前给友好提示，兜底交给数据库。

## 事务越短，锁的时间越少

转账、下单这类操作要写好几张表，事务保证它们作为一个整体生效：

```text
开始事务
  → 扣减库存（库存不足则失败）
  → 创建订单
  → 记录流水
提交事务（任何一步失败都回滚，前面的修改全部撤销）
```

**长事务。** 某个接口偶尔很慢，同时操作同一批数据的接口也跟着慢，报 `Lock wait timeout exceeded`。

原因是事务里做了慢操作：调外部接口、处理文件、循环大批数据。事务不提交，它锁住的行别人就动不了。

事务里只放必要的数据库写入。外部调用挪到事务外，见 [服务边界与业务编排](/backend/service-design)。大批量数据分批处理，一批一个事务。

**死锁。** 日志里偶尔出现 `Deadlock found when trying to get lock; try restarting transaction`。原因是两个事务以相反顺序锁资源：A 先锁行 1 再锁行 2，B 先锁行 2 再锁行 1，互相等。数据库检测到，会回滚其中一个。

处理办法三条。多行加锁按固定顺序，比如按 ID 从小到大。事务尽量短。对死锁做有限次自动重试，被回滚的事务重跑一次通常就过了。

## 边界：先把查询写对，再谈优化

索引解决“找得快”，事务解决“改得对”。两件事都不是越复杂越好。

示例以 MySQL 为主，原理在别的关系型库也通用，只是锁和隔离级别的实现不一样。

表还小、并发还低的时候，别急着上分区、读写分离。先把查询写对、唯一约束加上、事务缩短，大部分问题到这里就没了。

## 出问题先看这几处

- 慢查询：开慢查询日志，找最慢、最频繁的语句，用 `EXPLAIN` 分析，对照上面几种失效写法。
- 列表慢：数一次请求执行了多少条 SQL（ORM 一般能开 SQL 日志），先排查 N+1。
- 锁等待或死锁：MySQL 里执行 `SHOW ENGINE INNODB STATUS` 看最近一次死锁；查 `information_schema.innodb_trx` 找长时间没提交的事务。
- 重复数据：看对应字段有没有唯一约束。

## 想接着看

- [并发与限流](/backend/concurrency)：隔离级别、乐观锁和超卖。
- [缓存策略与一致性](/backend/cache)：数据库扛不住时的读优化。
- [SQL 批处理与结果集](/practice/sql-batch-result-contract)：批量 SQL 的真实踩坑。
