import { inBrowser } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import './custom.css'

// VitePress 路由会恢复阅读位置，避免浏览器后退时重复滚动已卸载的目录。
if (inBrowser) history.scrollRestoration = 'manual'

export default DefaultTheme
