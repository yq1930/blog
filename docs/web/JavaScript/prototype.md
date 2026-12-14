---
title: 原型与继承
description: 对象读属性时会沿着原型链往上找。看懂 new 和 class 背后的事，修掉实例共享数据、this 丢失这类 bug。
---

# 原型与继承

上周有个报错卡了一下午：`xxx is not a function`。方法明明定义在类里，控制台却说它不存在。把对象重新 new 一遍，又好了。

还有个更邪门的。新建两个实例，往其中一个里加数据，另一个也跟着变了。

再常见一点：把类的方法当回调传出去，`this` 突然变成 `undefined`。

这三个问题，一句话就能解释：JavaScript 的对象会沿着原型链去“借”属性。先看清这条链，再逐个拆。

## 找不到属性，就沿链往上问

你可以把对象想成一个学徒。被问到一个问题（读取属性）时，先看自己会不会。不会就去问师傅（原型），师傅不会就再往上问，一直问到祖师爷。祖师爷之上是 `null`，问到这里还没有答案，结果就是 `undefined`。

```js
const animal = {
  move() {
    return 'moving'
  }
}

const cat = Object.create(animal) // 创建一个以 animal 为原型的新对象
cat.name = 'Mochi'

cat.name   // 'Mochi'：自己就有
cat.move() // 'moving'：自己没有，从 animal 借来
cat.fly    // undefined：一路问到 null 都没有
```

```text
cat ──[[Prototype]]──► animal ──[[Prototype]]──► Object.prototype ──► null
 name                   move()                    toString()、hasOwnProperty()…
```

这就是为什么任何普通对象都能调用 `toString()`。它是从链条顶端的 `Object.prototype` 借来的。

如果 `cat` 自己也定义了 `move`，就会**遮蔽**原型上的同名方法，查找在第一层就结束了。

`instanceof` 也是顺着这条链找的。左边对象的原型链上出现右边的 `prototype`，结果就是 `true`。

调试时用这两个小工具看清链条：

```js
Object.getPrototypeOf(cat) === animal // true，查看“师傅”是谁
Object.hasOwn(cat, 'move')            // false，move 不是自己的，是借来的
```

> `__proto__` 是历史遗留的访问方式。调试时看看可以，业务代码里用 `Object.getPrototypeOf` / `Object.create`。

顺带说一句，遍历对象用 `Object.keys` / `Object.entries`，别用 `for...in`。后者会把原型上的属性也遍历出来。

## new 到底帮你做了什么

构造函数配合 `new` 时，JavaScript 帮你做了四件事：

1. 创建一个空对象；
2. 把这个对象的原型指向 `构造函数.prototype`；
3. 把这个对象当作 `this`，执行构造函数；
4. 如果构造函数没有返回别的对象，就返回这个新对象。

手写一遍就清楚了：

```js
function myNew(Constructor, ...args) {
  const obj = Object.create(Constructor.prototype) // 第 1、2 步
  const result = Constructor.apply(obj, args)     // 第 3 步
  // 第 4 步：构造函数返回对象（函数也算对象）就用它，否则返回新对象
  if (result !== null && (typeof result === 'object' || typeof result === 'function')) return result
  return obj
}

function Member(name) {
  this.name = name // 每个实例自己的数据
}
Member.prototype.greet = function () {
  return `你好，${this.name}` // 所有实例共享的方法
}

const m = myNew(Member, '小林')
m.greet() // '你好，小林'
```

判断返回的是不是对象，别用 `result instanceof Object`：跨 iframe 的对象、`Object.create(null)` 都会判错。

规律是：数据放在 `this` 上，每个实例一份；方法放在 `prototype` 上，所有实例共用一份。方法共享能省内存，数据也放进原型就会出事。

判断属性是不是实例自己的，用 `Object.hasOwn`。`in` 会把原型上借来的属性也算进去。

### 数组放到原型上，所有实例共享一份

给团队 A 加一个成员，团队 B 的列表里也出现了这个人。

```js
function Team() {}
Team.prototype.members = [] // ❌ 数组放在原型上

const a = new Team()
const b = new Team()
a.members.push('小林')
b.members // ['小林'] —— b 根本没加过
```

因为 `a.members` 在 `a` 自己身上找不到，就借到了原型上的那个数组。`push` 改的是这个共享数组本身，`b` 借到的自然是同一个。

修法是让可变数据在构造函数里初始化，每个实例各有一份：

```js
function Team() {
  this.members = [] // ✅ 每个实例自己的数组
}
```

写 `class` 时把数据放在 `constructor` 或类字段里，就天然不会犯这个错。原型上只放函数和真正的常量。

## class 只是更好写的原型

`class` 和 `extends` 把上面的原型关系写得更直观。底层仍然是原型链。

```js
class MemberProfile {
  constructor(name) {
    this.name = name
  }
  greet() {
    return `你好，${this.name}`
  }
}

class AdminProfile extends MemberProfile {
  constructor(name, permissions) {
    super(name) // 必须先调用父类构造函数，才能使用 this
    this.permissions = permissions
  }
  can(permission) {
    return this.permissions.includes(permission)
  }
}

typeof MemberProfile // 'function'：class 本质上还是函数
Object.getPrototypeOf(AdminProfile.prototype) === MemberProfile.prototype // true
```

```text
admin ──► AdminProfile.prototype ──► MemberProfile.prototype ──► Object.prototype ──► null
          can()                       greet()
```

如果在 `super()` 之前访问 `this`，会得到 `ReferenceError: Must call super constructor in derived class before accessing 'this'`。原因是子类实例要由父类构造函数先“造出来”，子类才能往上面加东西。

### 方法被传出去，this 就丢了

`this` 不是在定义时决定的，而是在调用时由“谁调用了它”决定。

```js
class Cart {
  constructor() {
    this.items = []
  }
  add(item) {
    this.items.push(item)
  }
}

const cart = new Cart()
;['苹果', '香蕉'].forEach(cart.add)
// TypeError: Cannot read properties of undefined (reading 'items')
```

`cart.add` 被当成普通函数交给 `forEach`，调用时前面没有 `cart.`，`this` 就丢了。`class` 内部默认是严格模式，丢失的 `this` 是 `undefined`，于是报错。

修法是在调用处用箭头函数包一层，实际调用仍然是 `cart.add(...)`：

```js
;['苹果', '香蕉'].forEach((item) => cart.add(item))
```

如果这个方法经常被传出去，也可以让它天生绑定实例。用类字段加箭头函数定义，箭头函数没有自己的 `this`，会捕获创建它时的实例。

```js
class Cart {
  items = []
  add = (item) => {
    this.items.push(item)
  }
}
```

或者在构造函数里写 `this.add = this.add.bind(this)`。

方法需要被传出去时（事件监听、定时器、数组方法），默认用箭头函数包一层。DOM 事件里还要注意：普通函数当监听器，`this` 指向触发事件的元素，不是你的实例。

## 继承还是组合

继承表达稳定的“**是一个**”关系：管理员是一个成员。如果只是想给对象加一种能力（能导出、能记录日志），优先用组合，也就是“**有一个**”：

```js
function createExporter(format) {
  return { export: (data) => `${format}:${JSON.stringify(data)}` }
}

class Report {
  constructor(exporter) {
    this.exporter = exporter // 有一个导出器，随时可以替换
  }
  save(data) {
    return this.exporter.export(data)
  }
}

new Report(createExporter('csv')).save({ id: 1 })
```

多层继承的问题是，子类依赖父类的内部细节。父类一改，所有子类都可能出问题。组合的部件可以单独测试、按需替换。

经验上，继承超过两层就该停下来，想想能不能改成组合。

## 出问题先看这几处

- 报 `xxx is not a function`：在控制台 `console.dir(obj)`，展开 `[[Prototype]]` 一层层看，方法到底挂在哪一层，有没有被同名属性遮蔽。
- 先确认对象是不是你以为的类型：`obj instanceof AdminProfile`。从接口拿到的普通对象不会自动带上类的方法，要 `new` 一次或手动转换。
- 报错里有 `undefined (reading ...)`：先怀疑 `this`。在方法第一行打断点，看 `this` 是什么，再往回找它是怎么被调用的。
- 数据“串了”：先怀疑共享引用。用 `Object.hasOwn(obj, 'key')` 看这个属性是不是实例自己的。

## 想接着看

- [闭包与作用域](/web/JavaScript/closure)：箭头函数为什么能“记住”外层的 `this`
- [ES6：作用域、模块与数据处理](/web/JavaScript/ES6)：`const` 对象为什么还能被改
- [TypeScript 的类型边界](/web/JavaScript/types)：用类型避免把普通对象当成类实例
