---
title: React Native iOS 环境排查
description: 从 Node 到 Metro，iOS 启动是一条五段的流水线。这篇讲怎么找到第一处真正报错，再按由轻到重清缓存。
---

# React Native iOS 环境排查

iOS 上跑不起来，很多人的第一反应是删 `node_modules`、删 Pods、删 DerivedData，再全部重装。

运气好问题没了。运气不好一个下午就过去了，下次再遇到还是不知道原因。

换个做法：先弄清楚启动要经过哪几段，找到**第一个**出错的地方，只处理那一段。后面的报错多半是连锁反应。

## 启动是一条五个工位的流水线

```text
① JS 依赖          npm / yarn / pnpm 按锁文件安装 node_modules
      ↓
② 原生依赖         CocoaPods 根据 ios/Podfile 安装原生库（生成 Pods 和 .xcworkspace）
      ↓
③ 原生编译         Xcode 编译 workspace（你的 App + Pods）
      ↓
④ 安装启动         把 App 安装到模拟器并启动
      ↓
⑤ 加载 JS          App 连接 Metro 开发服务器，下载并执行 JS 代码
```

哪个工位先出问题，后面都会跟着报错。所以先看谁先红，别从最后一个报错开始猜。

同一句红色报错，也可能是不同工位留下的。比如「找不到原生模块」，可能是 Pod 没装，也可能是装好了但没重新编译。这就是要按层定位的原因。

## 动手前，先记下版本和第一条错误

```sh
node --version
xcodebuild -version
pod --version
xcrun simctl list devices available   # 当前可用的模拟器
```

再对照项目 README 或团队约定的版本（Node、包管理器、Xcode、Ruby/CocoaPods）。版本不一致时先切版本，很多问题会直接消失。

切换 Node 版本或换包管理器之后，依赖要按锁文件重装一遍。只切版本、不重装，问题会换个样子继续出现。

然后找**第一条真正的错误**。终端最后几行往往只是「构建失败」这种总结，原因在更上面。Xcode 里打开 Report navigator，看完整的构建日志。

## 按层定位：谁先报错

| 出错的环节 | 典型现象 | 先做什么 |
| --- | --- | --- |
| ① JS 依赖 | 找不到命令、`Cannot find module` | 用项目约定的包管理器，按锁文件重新安装 |
| ② 原生依赖 | `pod install` 报错、找不到某个原生库 | 进 `ios` 目录看 Pod 的完整错误 |
| ③ 原生编译 | 签名错误、`No such module`、架构错误 | 用 Xcode 打开 `.xcworkspace` 看完整日志 |
| ④ 安装启动 | 没有可用的模拟器、启动后闪退 | 检查模拟器和 iOS 运行时是否装好 |
| ⑤ 加载 JS | 红屏、`Unable to load script`、找不到原生模块 | 看 Metro 有没有在跑、原生依赖有没有链接 |

## 几个高频的坑

### 打开的是 `.xcodeproj`

编译时报一堆 `No such module 'React'`，或者找不到某个第三方库的头文件。

CocoaPods 装完之后，你的 App 和 Pods 需要从 `.xcworkspace` 一起加载。直接开 `.xcodeproj`，Xcode 只看见你的 App，看不见依赖。

```sh
open ios/YourApp.xcworkspace   # 把 YourApp 换成实际的工程名
```

### 装了原生库，却报「找不到原生模块」

比如装了相机、存储、地图这类带原生代码的库，JS 一调用就红屏。提示类似 `TurboModuleRegistry.getEnforcing(...): 'Xxx' could not be found` 或 `Native module cannot be null`。

只装 npm 包、再在 Metro 里刷新 JS 是不够的。那段原生代码要经过 `pod install` 和编译，才进得了 App。

```sh
cd ios
bundle exec pod install   # 项目有 Gemfile 时，用 Bundler 锁定的 CocoaPods 版本
cd ..
npx react-native run-ios  # 重新编译原生工程，而不仅仅是刷新 JS
```

记住判断标准：**只改 JS，刷新就行；动了原生依赖（新增、升级、删除带原生代码的库），就要重新 `pod install` 并重新编译。**

### CocoaPods 版本不一致

同事那里 `pod install` 正常，你这里报错。或者 `Podfile.lock` 里的 CocoaPods 版本和本机不一样，每次装都多出一堆无关改动。

CocoaPods 是个 Ruby 工具，全局装的版本因人而异。RN 模板一般带 `Gemfile`，就是用来锁团队版本的。

```sh
bundle install
cd ios && bundle exec pod install
```

别把 `sudo gem install cocoapods` 全局装最新版当成万能解法。

### 红屏说加载不了 JS

提示 `No bundle URL present` 或 `Unable to load script`。也可能是 JS 改了，刷新后还是旧代码。

这都在第 ⑤ 段：Metro 没起、8081 被占，或者 Metro 缓存里还是旧的转换结果。

```sh
lsof -i :8081                    # 看看端口是不是被别的进程占了
npx react-native start --reset-cache   # 清空 Metro 缓存后重新启动
```

### 没有可用的模拟器

`run-ios` 报找不到指定的模拟器，或者 Xcode 设备列表是空的。

常见原因是升级 Xcode 后，对应版本的 iOS 运行时（Simulator Runtime）要单独下载。也可能是命令里的设备名本机没有。

去 Xcode 的 Settings → Components/Platforms 装运行时。用 `xcrun simctl list devices available` 确认设备名，再用 `--simulator "iPhone 16"` 指定。

## 确实要清缓存，就由轻到重

清缓存不是第一步。它只是把可疑的中间产物换掉，本身不告诉你原因。

确实要清的时候，按下面的顺序来。每做一步就重新试一次，别一口气全做完。这样省时间，也能知道是哪一步救回来的。

1. `npx react-native start --reset-cache`：清 Metro 的 JS 转换缓存。
2. `cd ios && bundle exec pod install`：让原生依赖和 `Podfile.lock` 对齐。
3. Xcode → Product → Clean Build Folder：清当前工程的编译产物。
4. 删 `~/Library/Developer/Xcode/DerivedData` 下对应项目目录：清 Xcode 中间产物。
5. 删 `node_modules` 后按锁文件重装：重装 JS 依赖。
6. `pod deintegrate` 后重新 `pod install`：重置原生依赖的集成状态，会改工程文件，先和团队确认。

越往下越耗时，影响也越大。第 6 步不该当成遇到报错就执行的通用命令。

## 每次都留一份记录

解决之后花两分钟记下来。下次自己或者同事再遇到同一个报错，能省几个小时。

记录里最值钱的是「第一条错误」的原文和定位到的那一层。命令和步骤只是过程，这两样才是别人能直接对照的东西。

```text
时间：
环境：Node x / Xcode x / CocoaPods x / macOS x
操作：执行了什么命令
第一条错误：（原文）
定位到的层：② 原生依赖
原因：
解决方法：
```

## 想接着看

- [前端调试技巧](/web/frontend/debugging)：「缩小范围」的通用排查方法
- [环境与配置管理](/engineering/environment)：统一团队的开发环境
- [浏览器兼容性](/web/frontend/compatibility)：另一类「我这里好好的」问题
