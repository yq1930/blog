---
title: 表单设计与校验
description: 表单是用户最容易放弃的地方。这篇讲清什么时候该报错、输入法和移动端那些坑，以及提交怎么不重复、不丢数据。
---

# 表单设计与校验

早上有用户来反馈：对着申请表填了二十分钟，点提交时网络断了，刷新一下，全没了。

另一个问题更常见。你在搜索框里打“上海”，拼音才打到 shang，列表已经开始拿 s、sh、sha 去搜了。

iPhone 上你还碰过这种事：点一下输入框，整个页面被放大，输完也缩不回去。

表单是用户最容易放弃的地方。这些细节一个没处理好，人就走了。下面按“先想清状态，再处理细节”的顺序说。

## 表单是台小状态机

每个字段有两组状态：有没有被碰过，值合不合法。没被碰过就是 pristine，用户离开过一次就是 touched。合法性可能还不知道，也可能在查重名这种异步校验里，最后落到合法或不合法。

```text
是否被碰过：  未触碰（pristine） ──用户离开过一次──► 已触碰（touched）
值是否合法：  未知 ──► 校验中（异步，如查重名）──► 合法 / 不合法
```

整个表单也有状态：填写中、提交中、已提交。提交失败要回到填写中，数据留着，把原因显示出来，而不是清空。

```text
填写中 ──点击提交──► 提交中 ──成功──► 已提交
                       │
                       └──失败──► 填写中（保留数据，显示原因）
```

状态想清楚，很多问题就有答案了。错误什么时候显示，看这个字段有没有被碰过。按钮能不能点，看表单是不是在提交中。

失败之后怎么办？回到填写中，保留数据。

## 什么时候该报错，怎么说

每输入一个字就校验，太吵。用户刚打出 `ab`，邮箱就报“格式错误”，很烦。

只在提交时校验，又太晚。你填完二十个字段，才知道第三个就错了。

比较顺手的做法是这样，你可以照着来。离开字段时校验第一次。出过错之后，改成输入时实时校验，让用户看到错误被修好。提交时再全量校验一次，包括没碰过的必填项。

```js
const touched = {}
const errors = {}

function onBlur(field) {
  touched[field] = true
  errors[field] = validate(field, form[field])
}

function onInput(field) {
  // 只有已经提示过错误的字段，才在输入时实时更新
  if (errors[field]) errors[field] = validate(field, form[field])
}

function onSubmit() {
  for (const field of Object.keys(form)) {
    touched[field] = true
    errors[field] = validate(field, form[field])
  }
  const firstError = Object.keys(errors).find((f) => errors[f])
  if (firstError) {
    document.getElementById(firstError)?.focus() // 把用户带到第一个错误处
    return
  }
  submit()
}
```

报错的时候，话要说到点子上。别写“无效”，写“邮箱格式不正确，应包含 @”。别写“必填”，写“请填写手机号”。也别把 409 Conflict 这样的东西直接甩给用户。

提示固定在字段下方，颜色和文字一起用，读屏软件也要能读到：

```html
<label for="email">邮箱</label>
<input id="email" type="email" aria-invalid="true" aria-describedby="email-error" />
<p id="email-error" class="field__error">邮箱格式不正确，应包含 @</p>
```

## 原生属性先把免费的用了

`type="email"`、`url` 能让手机弹出对应键盘，还顺带做基础格式校验；`tel` 只换拨号键盘，不校验内容。`inputmode="numeric"` 或 `decimal` 也只换键盘，不限制能输什么。

`autocomplete` 帮浏览器自动填充，其中 `one-time-code` 能自动填短信验证码。`enterkeyhint` 改的是手机键盘回车键上的字，比如 search、next、send。

`required`、`minlength`、`maxlength`、`pattern` 是基础校验。想完全自定义错误样式，给 `<form>` 加 `novalidate`，关掉浏览器默认气泡，自己接管。

## 输入法和手机上的坑

打“上海”，拼音 shang 还没选词，列表已经拿 s、sh、sha 搜了一遍。更糟的是，按回车选词，表单直接提交了。

用输入法时，拼音阶段的每次按键也会触发 input 和 keydown。这段“正在组字”的过程叫组合输入，浏览器会在开始和结束时分别触发 compositionstart 和 compositionend。

```js
input.addEventListener('input', (event) => {
  if (event.isComposing) return // 还在打拼音，先不处理
  search(event.target.value)
})

input.addEventListener('compositionend', (event) => {
  search(event.target.value) // 选词结束，用最终的汉字搜索
})

input.addEventListener('keydown', (event) => {
  // 输入法选词时按的回车，不应该提交表单
  if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
    submitSearch()
  }
})
```

`keyCode === 229` 是为了兼容部分浏览器：它们组字时不报 `isComposing`。另外，不同浏览器在组字结束时，compositionend 和 input 的先后顺序不一样，search 可能被连调两次。所以 search 自己最好加防抖，或者判断和上次关键词相同就跳过。

Vue 的 `v-model` 在文本框上默认会等组字结束才更新值，但你自己写的 `@input`、`@keydown.enter` 不会，得按上面这样判断。

所有搜索框、聊天输入框、回车提交的表单，都用中文输入法实际走一遍。

手机端还有两个常见的麻烦。

iOS Safari 在输入框字号小于 16px 时，会自动放大页面，方便用户看清。输完也不会缩回去。

```css
input,
select,
textarea {
  font-size: 16px; /* 或 max(16px, 1rem) */
}
```

别用 `user-scalable=no` 禁止缩放来“解决”它，那样会伤到需要放大页面的用户。

另一个坑出在输入框类型上。

手机号、身份证号、卡号用了 `type="number"`，开头的 0 不见了，很长的数字末尾变成了 0。输入框里还能打出字母 `e`。鼠标在框上滚一下，数值被加减了。

`type="number"` 是给“可以加减的数量”设计的，比如买几件。它把内容当数字处理。`e` 是科学计数法，`1e3` 是合法数字。

开头的 0 没有意义。超过 JavaScript 安全整数范围就丢精度。

```html
<input type="text" inputmode="numeric" autocomplete="tel" maxlength="11" />
```

手机号、验证码、证件号这类“由数字组成的文本”，用文本框加 `inputmode`。只有真正的数量才用 `number`。

## 提交：别重复，别丢，也别只信前端

网络慢时，用户以为没点上，又点一次，后台出现两条一样的订单。

你能做的是提交期间禁用按钮，同一时间只允许一个提交请求：

```js
let submitting = false

async function onSubmit() {
  if (submitting) return
  submitting = true
  submitButton.disabled = true
  submitButton.textContent = '提交中…'
  try {
    await api.createOrder(form)
    showSuccess()
  } catch (error) {
    showError('提交失败，请重试') // 数据保留在表单里，用户可以直接重试
  } finally {
    submitting = false
    submitButton.disabled = false
    submitButton.textContent = '提交'
  }
}
```

前端只能拦住手快，挡不住刷新重试和网络超时重发。真正可靠的去重靠后端。前端生成一个请求 ID 一起提交，后端据此判断处理过没有，详见 [事务、幂等与补偿](/practice/transactional-business-workflow)。

反过来，提交失败了，也不能把用户填的东西弄丢。

你填了很长的申请表，点提交时网络断了，页面一刷新全没了。

三件事分开做。提交失败不清空，只在成功后才重置表单。长表单输入时防抖存草稿到 `localStorage`，重新打开时问要不要恢复，提交成功后删掉草稿。有没保存的修改时，监听 `beforeunload` 提醒一句。

```js
const saveDraft = debounce(() => {
  localStorage.setItem('apply-form-draft', JSON.stringify(form))
}, 500)
```

密码、身份证号、银行卡号这些敏感字段，不要存进草稿。`localStorage` 里的数据是明文的，同一台设备上别人或恶意脚本都可能读到。

还有一条边界要记住。前端校验的作用，是让用户少犯错、早点发现。任何人绕开前端直接调接口，都能提交任意数据。所以必填、格式、长度、权限、金额范围，所有规则后端都得再校验一遍。

前后端的提示最好也统一：后端返回字段级错误，前端显示在对应字段下面。

## 字段太多就分步

超过十个字段，考虑拆成几步。每一步只校验当前步的字段。显示进度，比如“第 2 步，共 3 步”。

能返回上一步改，已填的不丢。最后给一步汇总确认。

分步不是越多越好。字段少就一页填完，硬拆成三步，反而多两次点击。

## 出问题的时候，先看这几处

想复现重复提交，你可以打开 Network 面板，把网速调成 Slow 4G，快速连点提交按钮，数一数发了几个请求。

输入法问题，你拿中文、日文输入法分别测搜索框和回车提交。

移动端问题，你尽量上真机测，模拟器很难复现 iOS 自动放大和键盘遮挡。顺便看看自动填充、验证码自动填入正不正常。

校验不一致，你用接口调试工具直接调接口，提交前端会拦的数据，确认后端也会拒绝。

## 想接着看

- [可访问性实战](/web/frontend/accessibility)：标签、焦点和错误播报
- [移动端适配](/web/frontend/mobile)：键盘弹起遮挡输入框
- [正则表达式实战](/web/JavaScript/regex)：格式校验的正则怎么写
