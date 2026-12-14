---
title: Flexbox 弹性布局
description: "三列都写 flex: 1 却不一样宽，长链接撑破容器。讲清 Flex 如何分空间和 min-width: 0 的作用。"
---

# Flexbox 弹性布局

上周改一个评论列表，右边那排操作按钮被挤出了屏幕。你查了半天，才发现是一条长链接把整行撑宽了。

再往前翻，类似的还有三件。三列都写了 `flex: 1`，内容多的那列明显更宽。头像被压成了椭圆。中间区域写了 `overflow: auto`，却死活不出现滚动条。

四个问题，一套规则。Flex 分空间只有五步，懂了就不用再靠试属性。

## 先分清两条轴

Flex 容器里有两条轴。主轴是子元素排列的方向，由 `flex-direction` 决定，默认 `row`，从左往右；交叉轴和它垂直。

```text
flex-direction: row                     flex-direction: column
主轴 ───────────────►                    主轴
┌──────────────────────┐                 │  ┌──────┐
│ [A]  [B]  [C]        │ ↕ 交叉轴         │  │ [A]  │
└──────────────────────┘                 │  │ [B]  │  ↔ 交叉轴
                                         ▼  │ [C]  │
                                            └──────┘
```

对齐属性都是相对轴说的，不是相对水平垂直。`justify-content` 管主轴上的分布。`align-items` 管交叉轴上的对齐，默认 `stretch`，没设尺寸的子元素会被拉满。`align-self` 只覆盖单个子元素。`gap` 管两个方向的间距。

所以把 `flex-direction` 改成 `column` 以后，想让元素水平居中，要改用 `align-items`。这就是“居中突然不生效”的常见原因。

```css
/* 水平垂直居中 */
.center {
  display: flex;
  justify-content: center;
  align-items: center;
}
```

## 空间是怎么分的

把一行想成一块蛋糕，容器宽度就是蛋糕。分法有五步：

1. 先按 `flex-basis` 给每人一份基础量。它是分配之前的大小，`auto` 表示按内容或 `width` 来。
2. 算剩余：容器宽度减去所有基础量，再减掉间距。
3. 有剩余，按 `flex-grow` 的比例分给大家。写 0 的人不参与。
4. 不够分，按 `flex-shrink` 乘基础量的比例，让大家往外吐。
5. 吐到最小尺寸就停。Flex 子元素的 `min-width` 默认是 `auto`，意思是不能比内容的最小宽度更窄，比如一条断不了行的长链接。

第 5 步是绝大多数怪现象的根源，后面几节都和它有关。

`flex` 是三个属性的简写：

| 写法 | 等价于 | 含义 |
| --- | --- | --- |
| `flex: 1` | `1 1 0%` | 基础量为 0，所有空间按比例平分 |
| `flex: auto` | `1 1 auto` | 先按内容给基础量，剩下的再平分 |
| `flex: none` | `0 0 auto` | 按内容大小，不伸也不缩 |
| `flex: 0 0 240px` | — | 固定 240px |

```css
/* 侧栏固定宽度，主区占满剩余空间 */
.layout { display: flex; }
.sidebar { flex: 0 0 240px; }
.main { flex: 1; min-width: 0; } /* min-width: 0 的作用见下文 */
```

## 写了 flex: 1，为什么不等宽、还会撑破

评论列表里最常见：一条带长链接的评论把整行撑宽，右边的按钮被挤出屏幕。

```css
.comment { display: flex; }
.comment__avatar { flex: none; }
.comment__text { flex: 1; } /* 看起来会自适应，但长链接还是溢出 */
```

`.comment__text` 看着会自适应，其实被第 5 步卡住了。它的 `min-width` 默认 `auto`，不愿意比自己内容更窄。长链接没有空格，断不了行，最小宽度就是整条链接的长度。

修法是允许它收缩到 0，同时允许长单词断行：

```css
.comment__text {
  flex: 1;
  min-width: 0;              /* 允许比内容更窄 */
  overflow-wrap: anywhere;   /* 长单词、长链接可以在任意位置断行 */
}
```

要单行省略号，同样离不开 `min-width: 0`：

```css
.title {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
```

三列都写 `flex: 1` 却不等宽，是同一件事的另一面。可能你写的其实是 `flex-grow: 1`，`flex-basis` 还是 `auto`，内容多的列基础量大，分到的剩余空间也多。也可能确实写了 `flex: 1`，但某列内容有很宽的最小尺寸，又撞上了 `min-width: auto`。

要严格等分，就补上 `min-width: 0`：

```css
.col {
  flex: 1;
  min-width: 0;
}
```

记住一句话：Flex 子元素里放了可能很长很宽的东西，比如文字、表格、代码块、图片，就给它加 `min-width: 0`。Flexbox 里一大半“为什么不收缩”的问题，都能这么解决。

要的是严格等宽几列，用 Grid 的 `grid-template-columns: repeat(3, minmax(0, 1fr))` 更直接。

## 图片为什么被压扁

一行里放头像和文字，文字一长，头像就变成了椭圆。图片也是 Flex 子元素，默认 `flex-shrink: 1`，空间不够时它也会跟着缩。

固定尺寸的元素，就别让它参与收缩：

```css
.avatar {
  flex: none; /* 等价于 0 0 auto：不伸不缩 */
  width: 48px;
  height: 48px;
  object-fit: cover;
}
```

反过来，图片被拉得和旁边文字一样高，是因为交叉轴默认 `align-items: stretch`。容器改成 `align-items: flex-start` 或 `center` 就行，也可以只给图片写 `align-self: flex-start`。

## 写了 overflow: auto 却不滚动

一个上中下的面板：顶部标题、中间列表、底部按钮。列表一长，整个面板被撑高，按钮被推出屏幕，中间那块就是不滚。

```css
.panel { display: flex; flex-direction: column; height: 100%; }
.panel__body { flex: 1; overflow: auto; } /* 期望它在中间滚动 */
```

还是第 5 步，只是换成了竖向。`flex-direction: column` 时，子元素的 `min-height` 默认是 `auto`。`.panel__body` 不愿意比内容更矮，于是把面板撑高，而不是自己滚动。

```css
.panel__body {
  flex: 1;
  min-height: 0; /* 允许比内容更矮，多出来的部分才会滚动 */
  overflow: auto;
}
```

外面还套着一层 Flex 容器的话，外层那个子元素也要同样处理。竖向布局里的滚动区域，从下往上逐层检查每个 Flex 子元素。

## 换行之后，最后一行对不齐

卡片列表用了 `flex-wrap: wrap` 加 `justify-content: space-between`。最后一行只有两张卡片时，它们被推到两端，中间空出一大块。

`justify-content` 是每一行单独算的。最后一行只有两个元素，`space-between` 自然把它们顶到两头。

需要行列都对齐的场景，换 Grid：

```css
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
  gap: 1rem;
}
```

Flex 的强项是沿一个方向流动，比如标签列表、按钮组，每行长短不一是正常的。行列都要对齐，那就是 Grid 的活。

## 几个能直接抄的片段

```css
/* 导航条：左侧 logo，右侧菜单 */
.navbar { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }

/* 输入框 + 按钮：输入框占满剩余空间 */
.input-group { display: flex; gap: 0.5rem; }
.input-group input { flex: 1; min-width: 0; }
.input-group button { flex: none; }

/* 页脚沉底：内容少时页脚也在页面底部 */
.page { display: flex; flex-direction: column; min-height: 100dvh; }
.page__main { flex: 1; }

/* 把最后一个元素推到最右边 */
.toolbar { display: flex; gap: 0.5rem; }
.toolbar__spacer { margin-left: auto; }
```

`margin-left: auto` 在 Flex 里会吃掉主轴上所有剩余空间。把某个元素单独推到一侧，用它最省事。

## 出问题先看这几处

- 溢出、不收缩、不滚动：先给可疑子元素加 `min-width: 0`，竖向加 `min-height: 0`。九成情况会立刻好。
- 对齐不生效：先确认主轴方向，再确认属性写在了容器还是子元素上。`justify-content` 写容器，`align-self` 写子元素。
- 想看清楚：DevTools 的 Elements 面板里，Flex 容器旁边有个 `flex` 标记，点开会在页面上画出容器、子元素和间距。再选中子元素，看 Computed 里的 `width`、`min-width`、`flex-basis`，确认它卡在哪一步。

## 想接着看

- [Grid 网格布局](/web/css/grid)：二维布局和 `minmax(0, 1fr)`
- [响应式布局与容器](/web/css/layout)：什么时候需要断点
- [前端调试技巧](/web/frontend/debugging)：更多 DevTools 用法
