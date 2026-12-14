import { spawnSync } from 'node:child_process'
import { createContentLoader } from 'vitepress'

const categories = {
  practice: '工程实践',
  basics: '前端基础',
  web: '前端应用',
  backend: '后端',
  engineering: '工程化',
  ai: 'AI'
}

interface Post {
  url: string
  title: string
  description: string
  category: string
  date: string
}

export declare const data: { posts: Post[], categories: Record<string, string> }

// 一次读取所有文章的最近修改时间。源码压缩包没有 Git 历史时省略日期。
function readDates() {
  const { stdout } = spawnSync('git', [
    '-c', 'core.quotepath=false', 'log', '--format=@%ct', '--name-only', '--relative', '--', '*.md'
  ], { cwd: new URL('../..', import.meta.url), encoding: 'utf8' })
  const dates = new Map<string, number>()
  let timestamp = 0
  for (const line of stdout?.split('\n') ?? []) {
    if (line.startsWith('@')) timestamp = Number(line.slice(1)) * 1000
    if (!line.endsWith('.md')) continue
    const url = '/' + line.slice(0, -3)
    if (!dates.has(url)) dates.set(url, timestamp)
  }
  return dates
}

export default createContentLoader('**/*.md', {
  transform(pages) {
    const dates = readDates()
    const formatter = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' })
    const posts = pages
      .filter(page => !page.url.endsWith('/'))
      .sort((a, b) => (dates.get(b.url) ?? 0) - (dates.get(a.url) ?? 0))
      .map(({ url, frontmatter }) => {
        const updated = dates.get(url)
        const basics = /^\/web\/(JavaScript|css)\//.test(url)
        return {
          url,
          title: frontmatter.title,
          description: frontmatter.description,
          category: basics ? 'basics' : url.split('/')[1],
          date: updated ? formatter.format(updated) : ''
        }
      })
    return { posts, categories }
  }
})
