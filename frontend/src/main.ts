import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import { restoreSession } from './services/session'
import 'sweetalert2/dist/sweetalert2.min.css'
import './styles/main.css'

async function bootstrap() {
	await restoreSession()
	createApp(App).use(router).mount('#app')
}

void bootstrap()
