<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { useRouter } from 'vitepress'
import { data } from './posts.data'

const { posts, categories } = data
const router = useRouter()
const pageSize = 8
const category = ref('')
const page = ref(1)
const filtered = computed(() => category.value
  ? posts.filter(post => post.category === category.value)
  : posts)
const pageCount = computed(() => Math.ceil(filtered.value.length / pageSize))
const visible = computed(() => filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize))

// 返回首页时恢复原来的筛选和页码，让浏览器能回到刚才阅读的位置。
onMounted(() => {
  const params = new URLSearchParams(location.search)
  const key = params.get('category')
  if (key && Object.hasOwn(categories, key)) category.value = key
  const current = Number(params.get('page'))
  if (Number.isInteger(current) && current > 0 && current <= pageCount.value) page.value = current
})

function select(key: string, current = 1) {
  category.value = key
  page.value = current
  const url = new URL(location.href)
  if (key) url.searchParams.set('category', key)
  else url.searchParams.delete('category')
  if (current > 1) url.searchParams.set('page', String(current))
  else url.searchParams.delete('page')
  history.replaceState(history.state, '', url)
}

async function changePage(current: number) {
  select(category.value, current)
  await nextTick()
  const library = document.getElementById('library')
  library?.focus({ preventScroll: true })
  library?.scrollIntoView()
}

function randomPost() {
  router.go(posts[Math.floor(Math.random() * posts.length)].url)
}

const route = [
  ['理解运行环境', 'JavaScript、浏览器与 CSS', '/web/JavaScript/ES6'],
  ['构建前端应用', '组件、路由、状态与性能', '/web/vue/component-design'],
  ['连接后端服务', '接口、认证、数据与缓存', '/backend/overview'],
  ['交付与维护', '协作、测试、发布与观测', '/engineering/git-workflow'],
  ['回到真实工程', '多端协作与旧系统改造', '/practice/']
]

const picks = [
  ['Lacus 如何管理 Agent 的会话与恢复？', '/ai/lacus-agent-runtime'],
  ['PHP 出现严重漏洞，旧项目怎么升级？', '/practice/php-critical-vulnerability-response'],
  ['编辑器如何可靠地保存草稿？', '/practice/notes-architecture'],
  ['一次需求到底要改哪里？', '/practice/full-stack-system-map'],
  ['数据已写入，外部调用失败怎么办？', '/practice/transactional-business-workflow'],
  ['如何逐步改造旧系统？', '/practice/legacy-modernization-roadmap']
]
</script>

<template>
  <main class="journal">
    <section class="cover" aria-labelledby="cover-title">
      <div>
        <h1 id="cover-title">技术手记</h1>
        <p>从浏览器到服务端，<span>记录开发中的问题与解法。</span></p>
        <div class="actions">
          <a href="#library" target="_self">
            浏览文章
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2v15m-6-6 6 6 6-6"/></svg>
          </a>
          <button v-if="posts.length" type="button" @click="randomPost">
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M2 5h2c4 0 6 10 10 10h4m-3-3 3 3-3 3M2 15h2c1.4 0 2.6-1.3 3.8-3M12 8c1-1.6 2-3 3-3h3m-3-3 3 3-3 3"/>
            </svg>
            随机一篇
          </button>
        </div>
      </div>
      <img src="/pond.webp" width="1983" height="793" alt="" fetchpriority="high" />
    </section>

    <div class="reading">
      <section id="library" aria-labelledby="library-title" tabindex="-1">
        <header class="section-head">
          <h2 id="library-title">文章索引<sup aria-live="polite">{{ filtered.length }}</sup></h2>
          <select aria-label="筛选文章" :value="category" @change="select(($event.target as HTMLSelectElement).value)">
            <option value="">全部分类</option>
            <option v-for="(label, key) in categories" :key="key" :value="key">{{ label }}</option>
          </select>
          <div class="filters" role="group" aria-label="筛选文章">
            <button type="button" :aria-pressed="!category" @click="select('')">全部</button>
            <button v-for="(label, key) in categories" :key="key" type="button"
              :aria-pressed="category === key" @click="select(key)">{{ label }}</button>
          </div>
        </header>
        <p v-if="!visible.length" class="empty">这个分类还没有文章。<button type="button" @click="select('')">查看全部</button></p>
        <article v-for="post in visible" :key="post.url" class="entry">
          <a :href="post.url">
            <div class="meta">
              <span>{{ categories[post.category] }}</span>
              <time v-if="post.date" :datetime="post.date">{{ post.date.replaceAll('-', '.') }}</time>
            </div>
            <h3>{{ post.title }}</h3>
            <p>{{ post.description }}</p>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 16 16 4M5 4h11v11"/></svg>
          </a>
        </article>
        <nav v-if="pageCount > 1" class="pagination" aria-label="文章翻页">
          <button type="button" :disabled="page === 1" @click="changePage(page - 1)">← 上一页</button>
          <span aria-live="polite">{{ page }} / {{ pageCount }}</span>
          <button type="button" :disabled="page === pageCount" @click="changePage(page + 1)">下一页 →</button>
        </nav>
      </section>

      <aside>
        <section aria-labelledby="route-title">
          <header class="section-head"><h2 id="route-title">阅读路线</h2></header>
          <ol class="route">
            <li v-for="([title, detail, url], i) in route" :key="url">
              <a :href="url">
                <span aria-hidden="true">{{ String(i + 1).padStart(2, '0') }}</span>
                <div><strong>{{ title }}</strong><small>{{ detail }}</small></div>
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10h14m-6-6 6 6-6 6"/></svg>
              </a>
            </li>
          </ol>
        </section>
        <section aria-labelledby="picks-title">
          <header class="section-head"><h2 id="picks-title">精选问题</h2></header>
          <ul class="picks">
            <li v-for="[question, url] in picks" :key="url"><a :href="url">{{ question }}</a></li>
          </ul>
        </section>
      </aside>
    </div>
  </main>
</template>

<style scoped src="./home.css"></style>
