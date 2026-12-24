import { createApp } from 'vue'
import PartsLibraryView from '../src/views/PartsLibraryView.vue'
import '../src/style.css'

createApp(PartsLibraryView, { initialPartId: 'rgv-dual' }).mount('#app')
document.querySelector('[data-category=vehicle]').click()
