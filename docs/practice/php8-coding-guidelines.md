---
title: PHP 8 升级后的编码规范与兼容检查
description: 从 PHP 7.3 升到 8.3，不报错不等于迁移完成。这篇按数组、数值、函数调用、静默变化分开讲，哪些会悄悄改结果。
---

# PHP 8 升级后的编码规范与兼容检查

升级上线那个星期，页面上的 500 都修完了，大家以为迁移结束。过一阵对账，退款金额却对不上。

再查，是金额计算里的浮点数在 PHP 8 下走了另一条分支；还有一处状态判断，`0 == 'invalid'` 在 7.3 里是 true，8 里变成 false。这类问题不报错，接口照样返回成功。

升级时把报错修掉，只解决了一半。旧版本里「告警后继续跑」的写法会变成异常，另一些代码不报错、结果却变了。下面按几类问题给规则，尽量用两个版本都能跑的语法。

## 先分清三种麻烦

升级后遇到的兼容问题，基本落在三类里。

第一类是直接失败：`TypeError`、`ValueError`、`Error`，或者文件根本编译不过。去查参数类型、函数签名和已移除的语法。

第二类是静默变化：请求成功，状态判断、金额或日期却不对。错误日志抓不到它，只能拿输入核对预期输出。

第三类是弃用告警：现在还能跑，日志里出现 `Deprecated`。可以放在日常维护里逐步清，别让它继续新增。

## 数组和对象：用之前先把类型定下来

集合的默认值写成 `[]`。不要用 `''` 同时表示「没有数据」和「还没赋值」，也不要让变量只在部分分支里赋值。

```php
$extraItems = [];

if ($includeExtra) {
    $extraItems = ['demo'];
}

$items = array_merge($items, $extraItems);
```

`in_array()` 的第二个参数必须是数组，`array_merge()`、`array_column()`、`array_reduce()` 也各有类型要求。查询或接口的返回值可能是 `false`、`null` 或字符串，先处理失败分支，再交给数组函数。

`count()` 和 `sizeof()` 只接受数组，或者实现了 `Countable` 的对象，普通对象不行。PHP 8 遇到不合法类型直接抛 `TypeError`（[count 官方说明](https://www.php.net/manual/en/function.count.php)）。

只判断单条查询有没有结果，就按契约看 `null` 或 `false`，不用数这一行有几个字段。`empty()` 能用在允许空值的地方，但它也把 `0`、`'0'`、`false` 当空。普通对象存在，也不代表里面有业务数据。

要按键名访问 JSON，就解码成数组，并把 JSON 和数据结构的校验一起做掉：

```php
$payload = json_decode($responseBody, true);

if (json_last_error() !== JSON_ERROR_NONE || !is_array($payload)) {
    throw new UnexpectedValueException('响应必须是有效的 JSON 集合');
}

if (!array_key_exists('status', $payload)) {
    throw new UnexpectedValueException('响应缺少 status 字段');
}

$status = $payload['status'];
```

想保留对象，就写 `$payload->status`。属性判断用 `isset()` 或 `property_exists()`：前者把值为 `null` 也当不存在，后者只看属性在不在。`array_key_exists()` 是给数组用的，别拿来查对象。

给属性赋值前，先把对象建出来：

```php
$result = new stdClass();
$result->items = [];

if ($hasItems) {
    $result->items = $items;
}
```

不要先设成 `''`，再指望赋值时自动变成对象。自定义类要提前声明属性。PHP 8.2 起，给普通自定义类动态加属性会发弃用告警，`stdClass` 之类的例外另有规则（[动态属性说明](https://www.php.net/manual/en/migration82.deprecated.php)）。

## 数字：先校验，再运算

`intval($page - 1)` 会先做减法，再转换结果。`$page` 是空串或不合法的字符串时，错误已经发生了。

输入要先按业务范围校验，再参与计算。比如分页要求正整数：

```php
$page = filter_var($rawPage, FILTER_VALIDATE_INT, [
    'options' => ['min_range' => 1, 'max_range' => 10000]
]);

if ($page === false) {
    throw new InvalidArgumentException('页码不合法');
}

$offset = ($page - 1) * $pageSize;
```

验证过的数值，可以显式写 `(int)` 或 `(float)`。但 `(int)'invalid'` 得到的是 `0`，它不会替你报输入错误。金额、数量、时间戳为空时，是拒绝、给默认值还是跳过，也得有明确的业务约定。

累加变量从 `0` 开始。`number_format()`、`round()`、`date()` 的入参也不能是可能为空串的字段。

除法先看除数。业务要求「数量必须为正」，就验证 `> 0`；负数也合法时，不能用正数判断代替非零判断。除数为零是报错还是返回默认值，由业务定。

`max()`、`min()`、`array_rand()` 不能接空数组，`str_repeat()` 的重复次数不能是负数。默认值要有明确含义，别把「没数据」伪装成一个真实结果。

BCMath 的操作数用十进制字符串。浮点数转字符串时可能变成科学计数法，参数就不合法了。浮点数已经损失的精度，后面再转换也补不回来（[BCMath 官方说明](https://www.php.net/manual/en/book.bc.php)）。

```php
$quantity = '250';
$factor = '0.000004';
$score = bcmul($quantity, $factor, 10);
```

所以别直接把浮点字面量交给 `bcmul()`。金额这类精度敏感的数据，从输入、存储到计算都保持约定的小数格式，小数位数和取值范围单独校验。

## 函数调用：定义和调用要对得上

很多看似零散的兼容错误，根子都是「调用和定义不一致」。

回调参数要传函数、闭包或可调用对象，说明文字不能当回调。字符串函数不要传数组；嵌套太深的调用先拆开，对着括号核对参数位置。静态调用方面，非静态方法通过实例调用；确实不依赖实例状态，才考虑改成静态方法。

构造函数统一写 `__construct()`，不要依赖和类同名的方法来初始化。PHP 8 不再把同名方法当构造函数，这个变化可能不报错，却让对象的初始化完全没执行，旧 SDK 尤其要查（[PHP 8.0 不兼容变更](https://www.php.net/manual/en/migration80.incompatible.php)）。

子类方法签名要兼容父类，参数、默认值、类型、返回类型、可见性都算。字符串要加引号，变量要带 `$`，常量在使用前定义，`true`、`exit` 这些拼写也别马虎。

`@` 不能当兼容方案。`@count($value)` 吞不掉 `TypeError`，给已移除的函数加 `@` 也不会让它回来。类型错了就修类型，调用错了就修调用。

## 不报错的变化，靠核对结果抓

PHP 7.3 里，`0 == 'invalid'` 是 `true`；PHP 8 里是 `false`。非严格的 `in_array()` 也会被数字和字符串的新比较规则影响。

你从外部拿到的状态码，先规定它必须是字符串，再做严格白名单判断：

```php
if (!is_string($status) || !in_array($status, ['draft', 'ready'], true)) {
    throw new InvalidArgumentException('状态不合法');
}
```

不要为了「兼容」把所有输入强转成整数。无效文本可能正好落进数值 `0` 对应的合法状态里。

拼接和算术分开写。PHP 8 调整了字符串拼接 `.` 与加减运算的优先级，混在一个表达式里，能跑也不一定还是原来的意思（[运算符优先级](https://www.php.net/manual/en/language.operators.precedence.php)）。

```php
$delta = $targetDay - $currentDay;
$modifier = ($delta >= 0 ? '+' : '') . $delta . ' days';
$timestamp = strtotime($modifier, $baseTimestamp);
```

先算差值，再拼日期表达式，比依赖隐式结合顺序好核对。

没加括号的多层完整三元表达式，在 PHP 8 里会编译失败。加括号时也不能只复刻旧版的左结合顺序，否则旧逻辑的错误会被原样留下。分支多了，直接写 `if / elseif / else`：

```php
if ($state === 'draft') {
    $label = '待处理';
} elseif ($state === 'ready') {
    $label = '可执行';
} else {
    $label = '未知';
}
```

`substr()` 有些过去返回 `false` 的情况，改成了返回空字符串，相关分支要重新核对。JSON 里浮点数的输出还受 `serialize_precision` 配置影响，两个环境的格式差异不能全怪 PHP 版本（[JSON 编码说明](https://www.php.net/manual/en/function.json-encode.php)）。

## 移除的和弃用的，分两步处理

先让代码能加载、能调用。下面这些写法已经被移除，遇到就按右边改：

| 旧写法 | 迁移方向 |
| --- | --- |
| `each()` | 改为 `foreach`，依赖内部指针时另行核对迭代行为 |
| `create_function()` | 改为闭包，确认变量捕获和作用域 |
| `get_magic_quotes_gpc()` | 删除过时判断；输入校验和 SQL 参数化仍需保留 |
| 无参数的 `mktime()` | 需要当前时间戳时使用 `time()` |
| `$text{0}`、`(real)$value` | 改为 `$text[0]`、`(float)$value` |
| `implode($items, ',')` | 使用 `implode(',', $items)` |
| `ereg()`、`split()`、`mysql_*` | 迁移到对应正则或数据库 API，并核对语义 |
| `money_format()` | 按地区与格式要求选择实现；`number_format()` 不是完整等价替换 |
| `mcrypt_*` | 制定加密迁移方案，验证历史密文；不能只替换成 OpenSSL 函数名 |

它们不是同一个版本移除的，别统称成「PHP 8 才移除」。另外，统一用 `<?php` 开标签，代码能不能跑不该取决于 `short_open_tag` 配置。

弃用项可以放在日常维护里逐步清。常见的有 `${name}` 插值、必选参数放在可选参数之后、给内置函数的非空标量参数传 `null`。还有普通类动态属性，以及 `utf8_encode()`、`utf8_decode()`、`strftime()` 这些旧函数（[PHP 8.1 弃用说明](https://www.php.net/manual/en/migration81.deprecated.php)）。

对应改法是：用 `{$name}`，整理参数顺序并同步调用方，声明属性，确认原始字符编码、时区和地区格式。

实现 `ArrayAccess`、`Iterator` 这些内部接口时，逐个核对方法的返回类型。暂时没法声明兼容返回类型的，`#[\ReturnTypeWillChange]` 可以过渡一下。弃用告警哪个大版本会变成错误，要逐项看官方说明。

## 数据访问层：无数据、失败、降级要分清

历史封装常见的契约有两种。单行查询无数据返回 `null`，失败返回 `false`。列表查询无数据返回 `[]`，失败返回 `false`；分页方法返回对象，列表挂在它的数据属性上。也有封装把存储过程失败统一转成空数组。

这些都是项目自己的实现，PHP 本身没规定。用之前先问清返回值，尤其别对分页对象本身调 `count()`。

`$items = $queryResult ?: [];` 能把假值转成空数组，但失败和空结果就分不清了，也挡不住非空字符串这类错误类型。核心流程更适合明确处理：

```php
if ($queryResult === false) {
    throw new RuntimeException('列表查询失败');
}

if (!is_array($queryResult)) {
    throw new UnexpectedValueException('列表返回值类型不合法');
}

$items = $queryResult;
```

只有允许降级的展示逻辑，才适合把失败记下来、转成空列表。聚合查询返回的 `false` 也不能直接当 `0`，那不是真实统计结果。

PDO 从 PHP 8.0 起默认抛异常，mysqli 从 8.1 起默认启用会抛异常的报告模式。旧代码如果只判断 `false`，可能接不到原来预期的失败结果（[mysqli 变更](https://www.php.net/manual/en/migration81.incompatible.php)）。

新代码要明确选错误模式，并在合适的边界处理异常。迁移期确实要保留静默模式，每次操作的返回值和错误信息都得继续查，不能把全局关异常当成修好了。

事务提交以后再出现响应格式、常量拼写这类错误，会变成「数据库成功，客户端收到失败」。回归时要核对实际业务状态，不能只看 HTTP 状态码，也不能直接重试写操作。

兼容层适合收敛存量。集中封装旧行为能少改很多地方，但新代码仍要传正确类型，失败语义要明确。整条调用链的返回值要一致。

修复还要按业务原意来。旧版因错误参数导致条件恒真，别为维持这个意外结果改成 `if (true)`。会改变业务结果的修复，要写进提交说明和回归范围。配置常量从统一入口取，兼容层的默认常量不能掩盖配置缺失。

## 回滚窗口里，两个版本都要能跑

只要还可能回到 PHP 7.3，新增代码就不能用旧版不支持的语法或函数。

`match`、`?->`、命名参数、联合类型、属性提升、`enum`、`readonly` 都是 PHP 8 才有的。还要注意 PHP 7.4 引入的箭头函数和类型属性。`str_contains()`、`str_starts_with()`、`str_ends_with()`、`array_is_list()` 这些函数，也不能出现在要兼容 7.3 的代码里。新语法会让文件加载失败，新函数则可能执行到那个分支才炸。

属性标注当兼容措施用时，单行、单独占一行，让旧版把整行当成 `#` 注释。

语法检查要分别用明确的二进制路径。下面是示例目录：

```powershell
& 'C:\runtime\php73\php.exe' -l '.\src\Example.php'
& 'C:\runtime\php83\php.exe' -l '.\src\Example.php'
```

`php -l` 只做语法检查。它证明不了扩展齐全、继承关系在加载时兼容，也证明不了业务结果对。回归还要覆盖空列表、查询失败、缺字段、无效数字、零除数、旧 SDK 初始化，以及事务已提交但响应失败这些路径。

验证放在隔离的开发或测试环境里做，回滚环境也要独立满足安全要求。双版本兼容只解决「代码能不能跑」，替代不了旧运行时的安全维护。

## 出问题先看这几处

- 页面报类型错误：先看你传的参数、函数签名、已移除语法，再确认扩展是否齐全。
- 接口成功但结果不对：拿同一条输入对比两个版本，重点看比较、拼接、三元和 JSON 输出。
- 数据库写成功但客户端报错：核对事务提交后的响应路径，别急着重试写操作。
- 日志里出现 `Deprecated`：按项清理，别用关日志或 `@` 盖住。

## 想接着看

- [PHP 严重漏洞处置与升级](/practice/php-critical-vulnerability-response)：运行时安全修复、Windows 扩展与迁移验证。
- [旧系统的渐进改造](/practice/legacy-modernization-roadmap)：如何划分持续改造的范围。
- [SQL 批处理与结果集](/practice/sql-batch-result-contract)：数据库执行结果如何传到页面。
- [如何学习 PHP](/backend/php-from-zero)：从请求、PDO 到事务的基础实践。
