import { createApp } from 'vue'
import App from './App.vue'
import './style.css'

try {
  const saved = localStorage.getItem('rgv.theme')
  document.documentElement.setAttribute('data-theme', saved === 'dark' ? 'dark' : 'light')
} catch {
  document.documentElement.setAttribute('data-theme', 'light')
}

createApp(App).mount('#app')
