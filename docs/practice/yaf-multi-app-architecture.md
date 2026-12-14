---
title: Yaf 多应用单体的边界与渐进治理
description: 多个入口共用一份代码，新人不知道从哪读起。这篇讲清 Yaf 的入口、启动、控制器和业务规则各归谁管，以及整理顺序。
---

# Yaf 多应用单体的边界与渐进治理

接手一个跑了多年的 PHP 仓库，第一眼是这样的。根目录里有 `public_console`、`public_mobile`、`public_callback`，旁边是一排 `application_console`、`application_mobile`。你很难一眼看出一个请求会进哪个目录，也不知道改这里会不会碰到那里。

所谓多应用单体，就是一个仓库里放着多个网站或 API 入口。它们接待不同客户端，但共用数据库、模型和公共代码。

这类系统不用急着拆微服务。更现实的目标，是先让你看懂三件事。请求从哪个入口进来，进的是哪个应用，真正的业务规则放在哪里。

::: info 关于示例
基于真实项目整理，代码已简化脱敏。应用名、控制器名、模型名、路由、表字段和配置都是教学示例，不对应真实系统。
:::

## 一个仓库，几个大门

把多应用单体想成一座商场。

入口是不同的大门：东门、西门、地下停车场入口。大门只负责把顾客引到对应区域，不在门口办业务。应用目录是不同的区域，有的要会员卡（Session 认证），有的凭工牌进出（Token），有的是送货通道（签名回调）。Bootstrap 是每个区域开门前的检查表：通电、开灯、检查收银机。业务服务是商场统一的规章制度：不管顾客从哪个门进来，退货规则都一样。模型和数据库是仓库。

```text
浏览器 / H5 / 小程序
          │
          ▼
   public_x/index.php       只选择应用
          │
          ▼
   application_x            处理认证和响应格式
          │
          ▼
   业务服务                  保存唯一一份业务规则
          │
          ▼
   模型 / 数据库 / 外部适配器
```

这套组织有实在的好处。共用数据库事务很直接，老代码能继续跑，部署链路比微服务短，公共业务不用走网络调用。问题通常不在单体本身，而在边界变模糊了。

| 位置 | 负责什么 | 不负责什么 |
| --- | --- | --- |
| 入口 | 选择应用，启动 Yaf | 查询数据库、处理业务参数 |
| 控制器 | 接收参数、调用服务、返回响应 | 写一整套业务流程 |
| 业务服务 | 编排一次完整的业务动作 | 输出 JSON、读取 Session |
| 模型或仓储 | 查询和保存数据 | 决定 HTTP 返回格式 |
| 公共库 | 在多个应用中含义一致的能力 | 堆放所有“可能复用”的函数 |

核心就一句话：入口保留差异，业务规则集中复用，每次只移动一小块。

## 每个入口都复制启动代码，改配置漏一处

要统一时区，改了五个入口文件，漏掉第六个。结果回调接口记录的时间全部差 8 小时。

原因很直接。每个入口都复制了跨域、会话、时区和路径设置。每个应用的 `Bootstrap.php` 也只有少量差异，却各自维护着大段相同代码。

修法是用一份清单说明每个应用，再让所有入口共用一个启动器。清单只保存非敏感信息。数据库口令、令牌和证书应该由部署环境注入，不能写进仓库。

```php
<?php

// bootstrap/web.php
define('APP_ROOT', dirname(__DIR__));

function runYafApp($appName)
{
    $catalog = require APP_ROOT . '/bootstrap/app_catalog.php';

    if (!isset($catalog[$appName])) {
        throw new RuntimeException('Unknown application');
    }

    date_default_timezone_set('Asia/Shanghai');

    $app = new Yaf_Application(APP_ROOT . '/config/app.ini');
    $app->setAppDirectory($catalog[$appName]['directory']);
    $app->bootstrap()->run();
}
```

于是移动端入口只剩两行核心代码：

```php
<?php

require dirname(__DIR__) . '/bootstrap/web.php';
runYafApp('mobile');
```

另一个入口只需要把 `mobile` 改成 `console`。入口里不要出现业务查询，也不要写死服务器的磁盘路径。

重复的 Bootstrap 初始化，收进父类：

```php
<?php

abstract class CommonBootstrap extends Yaf_Bootstrap_Abstract
{
    protected $config;

    public function _initConfig()
    {
        $this->config = Yaf_Application::app()->getConfig();
        Yaf_Registry::set('config', $this->config);
    }

    public function _initDatabase()
    {
        $factory = new DemoDatabaseFactory($this->config->database);
        Yaf_Registry::set('database', $factory->create());
    }

    public function _initPlugins(Yaf_Dispatcher $dispatcher)
    {
        foreach ($this->plugins() as $plugin) {
            $dispatcher->registerPlugin($plugin);
        }
    }

    protected function plugins()
    {
        return array();
    }
}
```

每个应用自己的 `Bootstrap.php` 只写差异。比如多注册一个登录插件，或者声明自己不需要模板。某个入口不需要模板或 Session，就不要为了“统一”强行初始化。

还有一点。别把差异全塞进公共启动器，写成一个巨大的 `if`。那只是把复制粘贴搬了个地方。简单差异放在清单里，行为上的差异交给插件或子类。

## 控制器里写业务，两个入口就有两套规则

同一个“创建订单”的校验规则，管理端控制器里写了一份，移动端又写了一份。后来移动端改了规则，管理端没改。两边创建出来的订单标准不一致。

根源是业务规则写在了控制器里。控制器绑在某个应用、某种协议上，换一个入口就只能复制。更糟的是控制器之间互相调用，把协议层和业务层绑死在一起。

修法是控制器只做协议转换。业务服务不读取 Yaf 的请求对象，也不直接输出 JSON：

```php
<?php

class DemoOrderController extends Yaf_Controller_Abstract
{
    public function createAction()
    {
        $input = array(
            'request_no' => $this->getRequest()->getPost('request_no'),
            'items' => $this->getRequest()->getPost('items'),
        );
        $result = $this->service()->create($input, $this->currentActor());
        $this->getResponse()->setBody(json_encode($result));
        return false;
    }
}

class CreateDemoOrderService
{
    private $orders;

    public function __construct($orders)
    {
        $this->orders = $orders;
    }

    public function create(array $input, $actor)
    {
        DemoOrderInput::validate($input);
        return $this->orders->create($input, $actor->id());
    }
}
```

管理端和移动端可以有不同的控制器、登录方式和响应格式，但调用的是同一个服务。业务服务的输入是普通数组或命令对象，不是 `Yaf_Request`。这样它才能同时被 Web 请求、命令行任务和测试使用。

## 公共库变成了杂物间

`library/Common.php` 有几千行。里面既有金额计算，也有某个页面专用的字段转换，还直接读取 Session 和请求参数。谁都不敢改，因为不知道会影响哪些入口。

一段代码进入共享层之前，先回答三个问题：

1. 它在多个应用中，表达的是同一个业务含义吗？
2. 它是否不依赖某个应用专属的 Session、Header 或页面？
3. 修改它时，能否用独立的测试证明没有破坏原来的行为？

三个都回答“是”，才适合共享。只给移动端做字段转换的代码，留在移动端应用里。真正通用的资格判断、金额计算和状态规则，才进入公共服务。公共服务需要的“当前操作人”“业务范围”，要显式地作为参数传入，而不是在内部读取全局变量。

调用方向保持单向：

```text
控制器 → 业务服务 → 模型或仓储 → 数据库
                    → 外部系统适配器
```

不要让公共模型反过来调用控制器，也不要让应用 A 直接加载应用 B 的控制器或视图。发现这类调用时，提取出双方真正需要的最小业务方法。

## 刚写进去的数据，马上查却查不到

提交订单后立即跳转到订单详情，偶尔提示“订单不存在”。刷新一下又有了。

数据库配置了主从复制。写操作走主库，读操作走从库。从库同步主库有一点延迟，写完立刻去从库读，就可能读不到。

修法有两条。关键的“写后立即读”场景，读取也走写连接（主库）。或者让写接口直接返回写入后的结果，前端不再立即查询。

这一条其实和 Yaf 无关，是存储层的事。但它经常披着“业务 bug”的外衣出现，你排查时容易忽略它。

## 渐进整理，一次只搬一小块

第一步，先画入口地图，不改代码。

把每个入口的调用方、应用目录、认证方式、要不要模板列出来。比如 console 对应 `application_console`，走内部浏览器和 Session，要模板；mobile 对应 `application_mobile`，走移动客户端和 Token，不要模板；callback 对应 `application_callback`，是外部回调和签名，不要模板。

然后逐个确认：Web 服务器的根目录指向哪个 `public_*`，入口有没有调用 `setAppDirectory()`。再看应用加载了哪些插件，哪些启动步骤完全相同，哪些模型被多个应用同时调用。这一步做完，新人就能顺着请求路径读代码了。

第二步，把入口减到最薄。先提取时区、基础响应头、配置路径和 Yaf 的创建过程。一次只迁移一个入口。迁完对比状态码、响应头、Session 行为、默认模块和控制器、异常返回。别在同一次改动里顺手改路由、改响应字段或升级框架。

第三步，合并 Bootstrap 的共同部分。先合完全相同、且没有业务含义的部分。包括配置加载、数据库连接装配、日志初始化、公共命名空间注册，还有统一异常入口。模板、认证、权限通常存在应用差异，交给子类或清单声明。判断标准不是“代码看起来很像”，而是“规则是否真的相同”。

第四步，从一条重复的业务开始收口。挑一个风险较低的动作，比如“查询一份演示单据”。先给现有返回结果写回归测试，再新建业务服务，让一个控制器先调用它。验证稳定后接入第二个控制器，最后删掉两处旧的重复规则。

第五步，给共享代码和依赖方向定规则。按前面那三个问题和单向调用规则执行，在代码评审里检查。

第六步，移出环境配置，再按小切片迁移。配置至少分三类。可以公开的默认值放配置样例。不同环境的值由部署环境提供。密钥和凭据只从安全配置中读取。路径用项目根目录和 `DIRECTORY_SEPARATOR` 组合，不在入口、控制器或公共库里写死某台服务器的磁盘目录。

之后每次只迁移一个“从入口到数据库的完整小功能”：

```text
移动端查询 → 控制器 → 查询服务 → 模型
```

不要一次把所有控制器、模型和目录全部改名。每个切片都保留旧的接口契约，验证通过后再继续下一个。

## 别一乱就拆微服务

觉得仓库太大、太乱，决定把某个模块拆成独立服务。拆完多了网络超时、重试、分布式一致性、独立部署和监控。原来的混乱却没有减少。

先在单体内部把边界理清楚：入口可识别、控制器足够薄、共享规则只有一份。即使仍然部署成一个单体，也比盲目拆服务更容易维护。等某个模块确实需要独立扩容或独立发布，再沿着已经清晰的边界拆出去。

## 出问题先看这几处

- 按请求的域名和路径，确认进入的是哪个 `public_*` 入口。
- 看入口选择了哪个应用目录，这个应用的 Bootstrap 加载了哪些插件。
- 找到对应的控制器和它调用的业务服务。
- 在日志里确认请求进了哪个应用、哪个业务服务。日志里应该记录这些信息。
- 涉及“刚写入就查不到”时，检查读请求走的是主库还是从库。

## 想接着看

- [多端系统全景图](/practice/full-stack-system-map)：一次需求会经过哪些层
- [旧系统渐进改造](/practice/legacy-modernization-roadmap)：改造的整体路线
- [后端服务如何组织](/backend/overview)：控制器与业务服务的分工
- [如何学习 PHP：从 0 到 1 做一个项目](/backend/php-from-zero)：先用一个小项目打好 PHP 基础
