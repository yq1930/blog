---
title: Gulp 4：维护旧项目
description: 老项目的 Gulp 一跑就报错。这篇讲清文件流，处理异步信号、Node 版本、node-sass 和 watch 退出。
---

# Gulp 4：维护旧项目

接手一个五年没人动的后台项目，`npm ci` 跑了十几分钟。`gulp build` 一启动就停住，终端只留一句 `Did you forget to signal async completion?`。

好不容易跑起来，改样式时少写一个 `}`，`watch` 直接退出。之后改什么都没反应，只能重新启动。

Gulp 是把“读文件 → 转换 → 写出文件”串成任务的老工具，很多老项目还在用。新项目用 Vite 或脚手架自带的功能够了。这篇先讲清它怎么工作，再逐个拆你大概率会撞上的报错。

## 它的思路就是一根水管

Gulp 的核心是流（stream）。你可以把它想成一根水管：

```text
src('src/styles/**/*.scss')    打开水龙头：把匹配的文件读进水管
  .pipe(sass())                第一道滤网：Sass 编译成 CSS
  .pipe(autoprefixer())        第二道滤网：加浏览器前缀
  .pipe(dest('dist/css'))      出水口：写到输出目录
```

文件在水管里流动，每过一个插件就被处理一次，最后由 `dest` 写到磁盘。一个任务就是一根完整的水管：

```js
const { src, dest, series, parallel, watch } = require('gulp')
const sass = require('gulp-sass')(require('sass'))

function styles() {
  return src('src/styles/**/*.scss', { sourcemaps: true })
    .pipe(sass().on('error', sass.logError))
    .pipe(dest('dist/css', { sourcemaps: '.' }))
}

function watchFiles() {
  watch('src/styles/**/*.scss', styles)
}

exports.styles = styles
exports.dev = series(styles, watchFiles)
```

这段里 `styles` 和 `watchFiles` 都是任务，`series` 把两个接成 `dev`。只有通过 `exports` 导出的任务，才能在命令行直接跑。

任务之间的先后关系，用 `series`（串行）和 `parallel`（并行）表达：

| API | 含义 | 适用 |
| --- | --- | --- |
| `series(a, b)` | `a` 完成后再执行 `b` | 先清空输出目录，再构建 |
| `parallel(a, b)` | 同时执行 | 样式、脚本、图片互不依赖 |
| `watch(glob, task)` | 文件变化时执行任务 | 本地开发 |

```js
exports.build = series(clean, parallel(styles, scripts, copyAssets))
```

有先后依赖的任务必须用 `series`，比如先清空 `dist` 再往里写文件。放进 `parallel`，会出现“刚生成的文件被删掉”这种随机问题。

## 任务什么时候算结束

报错长这样：

```text
The following tasks did not complete: styles
Did you forget to signal async completion?
```

有时干脆不报错，任务“瞬间完成”，后面依赖它的任务读不到文件。

Gulp 得知道一个任务什么时候结束。任务函数必须返回一个流、一个 Promise，或者调用传进来的回调。最常见的错是忘了写 `return`：

```js
function styles() {
  src('src/styles/**/*.scss').pipe(sass()).pipe(dest('dist/css')) // ❌ 没有 return
}
```

Gulp 拿不到这根水管，就不知道水什么时候流完。把 `return` 补上就行。非流的异步任务写成 `async` 函数：

```js
function styles() {
  return src('src/styles/**/*.scss').pipe(sass()).pipe(dest('dist/css')) // ✅
}

async function clean() {
  const { deleteAsync } = await import('del') // del 的新版本只提供 ES Module
  await deleteAsync(['dist/**'])
}
```

还有第三种写法：任务函数接收一个 `done` 回调，处理完调用 `done()`。三种方式选一种，别混着写，Gulp 只认第一个。

## 版本对不上：primordials 和 node-sass

这两个报错，根子都在 Node 版本。

拿较新的 Node.js 跑老项目，可能直接撞见：

```text
ReferenceError: primordials is not defined
```

这是项目还在用 Gulp 3。它依赖的一个旧模块用了 Node.js 内部写法，Node 12 及以后已经不支持。两条路：

- 临时：用 nvm 切回项目当年的 Node 版本，通常是 10 或更早。记得在项目里写 `.nvmrc`，别让下一个人再踩。
- 长期：升到 Gulp 4。注意 Gulp 3 用数组声明任务依赖的写法要改成 `series` / `parallel`：

```js
// Gulp 3 写法
gulp.task('build', ['clean', 'styles', 'scripts'])

// Gulp 4 写法：明确表达先后关系
exports.build = series(clean, parallel(styles, scripts))
```

升级前先确认 CI 和部署环境用的 Node 版本。本机跑通了，CI 上还可能是旧 Node，那条流水线一样会挂。

另一个是 `npm install` 时候 `node-sass` 报一大段编译错误，提到 `node-gyp`、`python`、`binding.node`。`node-sass` 是 C++ 版 LibSass 的绑定，每个版本只支持特定范围的 Node.js，要下载或现场编译二进制，Node 一换就可能装不上。而且 `node-sass` 和 LibSass 都已经停止维护。

换成官方维护的纯 JavaScript 实现 `sass`（Dart Sass），绝大多数语法完全兼容：

```bash
npm uninstall node-sass
npm install -D sass gulp-sass@5
```

```js
const sass = require('gulp-sass')(require('sass')) // gulp-sass 5 需要显式传入编译器
```

迁移后可能看到一些弃用警告，比如 `/` 当除法、`@import` 的写法。它们不影响当前构建，可以按提示慢慢改。

## 两个让 watch 停不下来的问题

第一个是改样式写错一个括号，`watch` 就退出了。原因是流里的错误没人处理，冒泡成未捕获异常，整个进程退出。

给 Sass 插件加错误处理，`sass.logError` 会打印错误并结束这次编译，进程还在：

```js
.pipe(sass().on('error', sass.logError))
```

其他插件也可以用 `gulp-plumber`。它挡在流中间，出错后让流继续走，不会把异常抛到进程顶层。

第二个是任务一遍遍执行，停不下来，CPU 占满。这通常是输出目录被包进了监听或输入范围：任务写出文件，触发监听，再次执行任务，又写出文件。

```js
watch('**/*.css', styles) // ❌ 连 dist 里新生成的 CSS 也被监听了
```

输入和监听只匹配源码目录，排除输出目录：

```js
watch('src/**/*.scss', styles)
```

## 接手老项目，先别急着升级

先把项目按原样跑起来，再一项一项升，每升一项验证一次。别在跑通之前顺手升级依赖，一次只动一项，出了问题容易回退。动手前确认四件事：

- Node.js 版本：看 `.nvmrc`、`engines` 字段、CI 配置或 README，用当年的版本先跑通；
- 锁文件：按锁文件安装（`npm ci`），别一上来就升级所有依赖；
- Gulp 主版本：看 `package.json` 里是 3 还是 4，两者写法不同；
- 输入输出目录：搞清楚 `src`、`dest` 和最终部署的目录，避免误删或循环构建。

至于要不要迁到 Vite，看项目状态。基本不再开发、偶尔改改样式，留在 Gulp 修好环境就行。还在持续开发、构建又慢、插件没人维护，再考虑迁。Gulp 里有大量定制任务（图片处理、文件生成）的，可以保留 Gulp 干这些，JS/CSS 构建交给 Vite。逐个任务替换，每替换一项就对比构建产物，确认页面效果一致。迁移也不是非做不可。Gulp 能稳定干活、需求又少，就没必要为了新而新。

## 想接着看

- [构建工具选型](/web/frontend/build-tools)：现代构建工具做了什么
- [技术债务治理](/engineering/tech-debt)：老项目依赖的渐进升级
- [前端工程化地图](/engineering/toolchain)：锁文件与 Node 版本管理
