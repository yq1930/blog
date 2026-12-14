---
title: 如何学习 PHP：从 0 到 1 做一个项目
description: 学完语法却做不出项目？先讲清一次请求怎么跑、分几个阶段学，再从空目录做迷你进销存，把 ==、金额、时区这些坑讲透。
---

# 如何学习 PHP：从 0 到 1 做一个项目

跟着教程写完 `echo 'Hello World'`，变量、数组、函数都学过。真要给项目写接口时，你却不知道文件该放哪。页面一片空白，控制台只有一个 500。

语法只是工具。门槛在于知道一次请求经过哪些步骤、谁负责。下面先讲原理，再动手做迷你进销存。

## 每个请求都从零开始

最常见的部署组合是 Nginx + PHP-FPM，一次请求大致这样走：

```text
浏览器：GET /products
   │
   ▼
Nginx：静态文件直接返回，
       其余请求交给 PHP-FPM
   │
   ▼
PHP-FPM：派一个空闲的进程处理
   │
   ▼
执行 public/index.php：
 ① 加载代码（OPcache 有缓存）
 ② 读取配置、连接数据库
 ③ 路由 → 控制器 → 业务 → 数据库
 ④ 输出 JSON
 ⑤ 释放全部变量，等下一个请求
```

PHP-FPM 像一家酒店，每个请求住进刚打扫好的客房，上一位客人留下的东西看不到。客房数量有限（`pm.max_children`），慢请求不走，新来的排队。

Node.js 这类常驻进程更像合租公寓，共用一个客厅（进程内存）。全局变量不会带到下一个请求，要放 Session、数据库或 Redis。慢请求占着进程，外部调用要设超时。

## 先做个小项目，再回头学框架

学 PHP 常见的两个误区：只看语法不动手；一上来学框架，出了问题不知道框架做了什么。更顺的顺序是先手写小项目，再学框架。

几个习惯：知识点写成能跑的小程序。查官方手册（[PHP 中文手册](https://www.php.net/manual/zh/)）重点看返回值和更新日志。读别人的项目从入口文件开始。写作时（2026 年 10 月）PHP 8.4、8.5 在主动支持期，8.2、8.3 只做安全修复，以 [Supported Versions](https://www.php.net/supported-versions.php) 为准。

## 从空目录做出一个迷你进销存

接口很小：管理商品，记录出入库，库存不能被卖成负数。路由、校验、数据库、事务、错误处理都在里面。

### 先想清楚接口会怎么失败

一共五个接口：商品列表、新建、入库、出库、查库存流水。返回结构统一，调用方看 `code` 判断成败，`requestId` 用来在日志里定位：

```text
成功：{"code":"OK","data":{...},"requestId":"..."}
失败：{"code":"INSUFFICIENT_STOCK","message":"库存不足","requestId":"..."}
```

### 一个入口，四层分工

先把项目跑起来，看到 `{"hello":"PHP"}` 就说明环境正常。目录再长成这样：

```bash
mkdir -p mini-inventory/public && cd mini-inventory
echo '<?php echo json_encode(["hello" => "PHP"]);' > public/index.php
php -S 127.0.0.1:8000 -t public
```

```text
mini-inventory/
├── composer.json            依赖和自动加载配置
├── config/config.php        配置：只从环境变量读取
├── database/schema.sql      建表语句
├── public/index.php         唯一入口，Web 服务器只暴露 public 目录
├── src/
│   ├── Http/                路由、读取 JSON、参数校验
│   ├── Controller/          取参数 → 调用 Service → 交回结果
│   ├── Service/             业务规则和事务
│   ├── Repository/          只写 SQL
│   ├── Database.php         创建数据库连接
│   └── BusinessException.php
├── tests/                   自动化测试
└── var/                     SQLite 数据库文件，不提交到 Git
```

分层的原因见 [后端服务如何组织](/backend/overview)。所有请求都经过 `public/index.php`，公共逻辑只写一次。Web 根只指向 `public`。完整代码按目录树自己写一遍，比复制现成的有用。依赖交给 Composer：`"App\\": "src/"` 让类自动从 `src/` 加载，见 [Composer 文档](https://getcomposer.org/doc/)。

### 建表：让数据库兜底

商品表存库存，流水表记每次出入库，对账时能查清去向：

```sql
-- 商品：库存直接存在商品表上，CHECK 约束兜底，库存永远不会变成负数
CREATE TABLE products (
    id    INTEGER PRIMARY KEY AUTOINCREMENT,
    sku   TEXT    NOT NULL UNIQUE,
    name  TEXT    NOT NULL,
    stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0)
);

-- 库存流水：每一次入库、出库都留一条记录，方便对账
CREATE TABLE stock_movements (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products (id),
    change_qty INTEGER NOT NULL,
    reason     TEXT    NOT NULL,
    created_at TEXT    NOT NULL
);

CREATE INDEX idx_movements_product ON stock_movements (product_id, id);
```

`UNIQUE` 和 `CHECK (stock >= 0)` 是最后一道防线：代码写错了，数据库也不接受重复的 SKU 和负库存。选 SQLite 是因为它就是一个文件；换 MySQL 时 `AUTOINCREMENT` 改 `AUTO_INCREMENT`，字符集用 `utf8mb4`。

### 连接数据库：配置只从环境变量来

本地不设置就用 SQLite 文件，线上用环境变量换成 MySQL，代码一行不用改，口令也不会进仓库：

```php
<?php

declare(strict_types=1);

namespace App;

use PDO;

final class Database
{
    /** @param array{dsn: string, user: ?string, password: ?string} $config */
    public static function connect(array $config): PDO
    {
        $pdo = new PDO($config['dsn'], $config['user'], $config['password'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,       // SQL 出错直接抛异常
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,  // 查询结果是关联数组
        ]);

        if (str_starts_with($config['dsn'], 'mysql:')) {
            $pdo->setAttribute(PDO::ATTR_EMULATE_PREPARES, false); // 用 MySQL 原生预处理
        }
        if (str_starts_with($config['dsn'], 'sqlite:')) {
            $pdo->exec('PRAGMA foreign_keys = ON');                // SQLite 默认不检查外键
        }

        return $pdo;
    }
}
```

`ERRMODE_EXCEPTION` 让 SQL 出错抛异常，PHP 8 起默认如此。连 MySQL 要关掉模拟预处理，DSN 写 `charset=utf8mb4`，否则中文可能乱码。SQLite 默认不检查外键，要手动打开。

### 数据层只管 SQL，别把输入拼进去

数据层只读写数据库，不做业务判断。SQL 全用 `?` 占位，值通过 `execute([...])` 传。拼接的代价很直接：

```php
// 危险：输入里的单引号把字符串提前结束了
$sql = "SELECT * FROM products WHERE sku = '" . $_GET['sku'] . "'";
```

输入里的单引号提前结束了字符串，`OR '1'='1'` 让条件永远成立。实测同样的输入，拼接查出 2 行，预处理查出 0 行：

```php
$stmt = $pdo->prepare('SELECT * FROM products WHERE sku = ?');
$stmt->execute([$_GET['sku']]);
```

`execute([...])` 的值一律当字符串，`LIMIT` 这种位置用 `bindValue(..., PDO::PARAM_INT)` 明确类型。表名、排序字段只从白名单取值，例如 `in_array($sort, ['id', 'stock'], true)`。

### 扣库存：把判断和扣减写成一条 SQL

只剩 1 件库存，两个顾客几乎同时下单，都显示成功，库存变成 -1。先查后扣分两步：A 查到 1，B 也查到 1，都判断够，各扣一次。多进程下这种交错迟早发生。把判断和扣减写进同一条 SQL，再看影响行数：

```sql
UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?
```

影响 1 行说明扣好了。影响 0 行说明库存不够。同一行的更新在数据库里排队，第二个请求看到的是扣减后的库存。库存、余额、优惠券都这么写。必须先查再改时，在事务里用 `SELECT ... FOR UPDATE` 锁住这一行。详见 [数据库索引与事务](/backend/database) 和 [并发与限流](/backend/concurrency)。

### 业务失败用异常，入口统一收尾

参数不对、商品不存在、库存不足都是预期内的失败，用带错误码的异常表达，示例里叫 `BusinessException`。校验只查格式，库存够不够留给 Service。路由把方法加路径交给处理函数：方法不对 405，路径不存在 404。控制器只取参数、调 Service、交回结果。最后在唯一入口装起来：

```php
<?php

declare(strict_types=1);

use App\BusinessException;
use App\Controller\ProductController;
use App\Database;
use App\Http\Json;
use App\Http\Router;
use App\Repository\ProductRepository;
use App\Service\StockService;

require dirname(__DIR__) . '/vendor/autoload.php';

$config = require dirname(__DIR__) . '/config/config.php';
date_default_timezone_set($config['timezone']); // 时区只在这一个地方设置

$requestId = bin2hex(random_bytes(8)); // 每个请求一个 ID，日志和响应里都带上

// 业务错误码 → HTTP 状态码
$statusMap = [
    'VALIDATION_FAILED' => 422,
    'NOT_FOUND' => 404,
    'METHOD_NOT_ALLOWED' => 405,
    'SKU_EXISTS' => 409,
    'INSUFFICIENT_STOCK' => 409,
];

try {
    $pdo = Database::connect($config['db']);
    $controller = new ProductController(new StockService($pdo, new ProductRepository($pdo)));

    $router = new Router();
    $router->add('GET', '/products', fn () => $controller->list());
    $router->add('POST', '/products', fn () => $controller->create(Json::readBody()));
    $router->add('POST', '/products/{id}/stock-in', fn (array $p) => $controller->stockIn($p['id'], Json::readBody()));
    $router->add('POST', '/products/{id}/stock-out', fn (array $p) => $controller->stockOut($p['id'], Json::readBody()));
    $router->add('GET', '/products/{id}/movements', fn (array $p) => $controller->movements($p['id']));

    $path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
    $data = $router->dispatch($_SERVER['REQUEST_METHOD'] ?? 'GET', $path);

    Json::send(200, ['code' => 'OK', 'data' => $data, 'requestId' => $requestId]);
} catch (BusinessException $e) {
    Json::send($statusMap[$e->errorCode] ?? 400, [
        'code' => $e->errorCode,
        'message' => $e->getMessage(),
        'requestId' => $requestId,
    ]);
} catch (Throwable $e) {
    // 真正的原因只写进日志；返回给用户的内容不暴露 SQL、路径和堆栈
    error_log(sprintf('[%s] %s: %s at %s:%d', $requestId, $e::class, $e->getMessage(), $e->getFile(), $e->getLine()));
    Json::send(500, ['code' => 'INTERNAL_ERROR', 'message' => '服务器开小差了，请稍后再试', 'requestId' => $requestId]);
}
```

异常分两类。`BusinessException` 返回错误码和提示，状态码查 `$statusMap`。其他异常是程序问题，细节只写日志，对外只给通用提示。开发环境打开 `display_errors` 和 `error_reporting = E_ALL`，生产环境关显示、开日志。实测换成没建表的空库，接口返回 `{"code":"INTERNAL_ERROR","message":"服务器开小差了，请稍后再试","requestId":"856a0cbbcc185d6f"}`，日志里是 `[856a0cbbcc185d6f] PDOException: SQLSTATE[HY000]: General error: 1 no such table: products at ...`。

### 跑起来，用失败的请求验一遍

`php -S` 只用于本地开发。用 curl 或 Postman 把失败路径逐个试：重复 SKU 返回 409 和 `SKU_EXISTS`，`sku` 为空或 `quantity` 传 `"5"` 返回 422，商品不存在 404。

测试才能保证以后不坏。PHPUnit 12 需要 PHP 8.3 及以上。测试直接调 Service，用内存 SQLite，每个测试一个全新数据库，见 [PHPUnit 文档](https://docs.phpunit.de/)：

```bash
vendor/bin/phpunit tests
# OK (2 tests, 5 assertions)
```

优先测失败的路径。成功调一次就够；库存没变、没多出流水这些副作用，只有测试替你查。

## 上线后，环境跟你本地不一样

上线要装 Nginx、PHP-FPM 和扩展（用 MySQL 时加 `pdo_mysql`、`mbstring`），执行 `composer install --no-dev --optimize-autoloader`，再建表、改配置、重载 PHP-FPM。Nginx 只暴露 `public` 目录、只执行入口文件。`clear_env` 默认是 yes，系统环境变量不会传给 PHP，要用的得在 `env[...]` 里声明。关键配置如下，命令行和 FPM 可能各读一份：

```ini
; 命令行和 PHP-FPM 可能各读一份 php.ini，两份都要改
display_errors = Off
log_errors = On
error_log = /var/log/php/error.log
date.timezone = Asia/Shanghai
opcache.enable = 1
; 不再检查文件是否修改：性能更好，但每次部署后必须重载 PHP-FPM
opcache.validate_timestamps = 0
```

配置改完先用 `nginx -t`、`php-fpm -t` 检查。上线后怪事不断。改了代码不生效，是 `opcache.validate_timestamps = 0`；`getenv()` 返回 `false`，是 `clear_env` 拦了变量；网页报缺扩展，是网页和命令行读的 php.ini 不是同一份。所以部署脚本最后一步固定重载 PHP-FPM。

## 语言层面的坑，框架帮不了你

### 比较用 `===`

订单状态 `0` 表示「待支付」。前端没传 `status` 时 `$status` 是 `null`，`$status == 0` 却成立，接口把请求当成了查询待支付订单。因为 `==` 会先转换类型再比较：

```php
var_dump(null == 0);                  // true
var_dump('1e3' == '1000');            // true：两个“数字字符串”按数值比较
var_dump(in_array('1e1', ['10']));    // true：in_array 默认也是宽松比较
var_dump('abc' == 0);                 // PHP 8 是 false，PHP 7 是 true
```

`switch` 也做宽松比较，`$status` 为 `null` 时会进入 `case 0`；`match` 是严格比较。比较一律用 `===`，`in_array` 传 `true`，多分支用 `match`。实测 `'abc' == 0` 在 PHP 7.3 上是 `true`，8.4 上是 `false`。

### 返回的列表变成对象

前端报错 `list.map is not a function`。查接口，平时返回 `[3,7]`，这次返回 `{"0":3,"2":7}`。PHP 数组是有序字典，只有键是从 0 开始的连续整数，`json_encode` 才输出成数组。经过 `array_filter`、`unset` 后键不连续，就成了对象：

```php
$ids = [3, 0, 7];
echo json_encode(array_filter($ids));                 // {"0":3,"2":7}
echo json_encode(array_values(array_filter($ids)));   // [3,7]
```

返回列表之前用 `array_values()` 重新编号。PHP 8.1 起可以用 `array_is_list()` 检查。

### 金额和时区各错各的

商品价格 19.99 元，换算成「分」存库，结果存成了 1998。浮点数没法精确表示大多数小数，`19.99 * 100` 实际是 `1998.9999999999998`，`intval` 截掉小数：

```php
var_dump(0.1 + 0.2 == 0.3);         // false
echo intval(19.99 * 100);            // 1998
echo (int) round(19.99 * 100);       // 1999
echo bcmul('19.99', '100', 0);       // 1999：bcmath 用字符串做十进制运算
```

金额一律用整数「分」保存和计算，只在显示时换算成元。必须做小数运算时用 bcmath，换算时先 `round` 再转整数。数据库金额用整数或 `DECIMAL`，不要用 `FLOAT`、`DOUBLE`。

时间也一样。系统里至少三个「钟」：PHP、数据库、服务器的时区。没配 `date.timezone` 时 PHP 默认 UTC，比北京时间晚 8 小时；SQLite 的 `CURRENT_TIMESTAMP` 也是 UTC。在 php.ini 里设 `date.timezone = Asia/Shanghai`，两份都要设。时间统一由 PHP 生成后写库，接口返回带时区的时间。

### 中文截断和 foreach 引用

列表接口把标题截成前几个字，某些数据返回空白，也没有任何报错。`strlen`、`substr` 按字节计算，一个汉字占 3 个字节。截到汉字中间，字符串不再是合法 UTF-8，`json_encode` 遇到它会直接返回 `false`：

```php
$title = '你好世界';
echo strlen($title), ' ', mb_strlen($title);    // 12 4
$short = substr($title, 0, 4);                   // 截到了第二个汉字的中间
var_dump(json_encode(['title' => $short]));      // bool(false)
echo json_last_error_msg();                      // Malformed UTF-8 characters, possibly incorrectly encoded
echo json_encode(['title' => mb_substr($title, 0, 2)], JSON_UNESCAPED_UNICODE); // {"title":"你好"}
```

`echo false` 什么也不输出，接口就是一片空白。处理中文要用 `mb_` 开头的函数（`mb_strlen`、`mb_substr`）。`json_encode` 加上 `JSON_THROW_ON_ERROR` 和 `JSON_UNESCAPED_UNICODE`，失败时抛异常。MySQL 的表和连接都用 `utf8mb4`。

另一个是 `foreach` 的引用。循环两次之后，数组最后一个元素被莫名其妙改掉了：

```php
$prices = [10, 20, 30];
foreach ($prices as &$price) {   // 用引用，把每个价格翻倍
    $price *= 2;
}
foreach ($prices as $price) {    // 只是想再遍历一次
}
echo json_encode($prices);       // [20,40,40]：最后一个元素被改了
```

第一个循环结束后，`$price` 仍然是最后一个元素的引用。第二个循环每次给 `$price` 赋值，其实都在改最后一个元素。引用循环结束后立刻 `unset($price)`，或者改用 `array_map`。

### 输出之前的空格和 BOM

本地正常，线上日志里出现 `Cannot modify header information - headers already sent by (output started at xxx.php:1)`。`header()` 必须在任何输出之前调用，`<?php` 前的空格、文件开头的 BOM、被引入文件结尾 `?>` 后的换行，都算「输出」。php.ini 模板默认开启 4096 字节输出缓冲，问题被掩盖；线上关了缓冲或输出超过缓冲区大小，问题就暴露。

报错里的 `output started at 文件:行号` 就是多余输出的位置。纯 PHP 文件省略结尾的 `?>`，保存为不带 BOM 的 UTF-8。这也是 [PER 代码规范](https://www.php-fig.org/per/coding-style/) 的要求。

## 小项目长大以后

把前面那个小项目和一个运行多年的真实系统放在一起看，差别往往不在语言。那个系统基于 Yaf 框架，有 12 个 `public_*` 入口和对应的 `application_*` 目录。每个入口各自启动 Session、设置时区，改一个公共设置要改 12 处。依赖也散了，两个 SDK 各自带 `vendor`，同一个库装好几份。这些不是「PHP 不行」，而是边界没跟着调整。想看这类系统怎样整理，可以接着读 [Yaf 多应用单体的边界与渐进治理](/practice/yaf-multi-app-architecture)。另一篇讲 [旧系统怎么改：不推倒重来的渐进式路线](/practice/legacy-modernization-roadmap)。

另一个坑很典型：页面同时发出几个接口请求，一个慢，其他也跟着慢，看起来像在排队。默认的文件存储下，`session_start()` 会给当前用户的 Session 文件加锁，直到脚本结束或调用 `session_write_close()` 才释放（见 [PHP 手册](https://www.php.net/manual/zh/function.session-write-close.php)）。同一个浏览器带同一个 Session ID 的请求只能排队执行。

修法：不需要 Session 的请求不启动 Session；需要的请求读完数据立刻 `session_write_close()`，再去做耗时的工作：

```php
session_start();
$userId = $_SESSION['user_id'] ?? null;  // 先把需要的数据读出来
session_write_close();                   // 立刻释放锁，后面的慢操作不再挡住这个用户的其他请求

$report = buildSlowReport($userId);
```

用 Token 认证的接口没有这个问题，见 [认证、授权与会话](/backend/authentication)。不要把 `session_start()` 写进所有请求都会执行的入口。

## 出问题先看这几处

- 看状态码和响应体：500 先查日志；4xx 看错误码和提示。
- 看日志：PHP 错误日志、PHP-FPM 日志、Nginx 的 error.log，有 requestId 就按它搜。
- 确认环境再缩小范围：`php -v`、`php -m`、`php --ini` 看版本、扩展和配置。`php -l` 查语法。关键位置 `error_log(json_encode($data))` 打点或 Xdebug 下断点。改了不生效，先确认改的是运行中的文件。

## 想接着看

- [后端服务如何组织](/backend/overview)：控制器、业务服务和数据层怎么分工
- [数据库索引与事务](/backend/database)：事务和锁的更多细节
- [错误处理与请求追踪](/backend/error-handling)：错误码设计和 requestId
- [PHP The Right Way](https://phptherightway.com/)：社区整理的 PHP 最佳实践
