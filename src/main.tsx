import React from 'react'
import ReactDOM from 'react-dom/client'
import { HelmetProvider } from 'react-helmet-async'
import App from './App'
import { FROZEN_APPEARANCE } from './lib/appearance'
import { getAppearance, saveAppearance } from './lib/storage'
import './styles/tokens.css'
import './styles/global.css'
import './styles/appearance.css'
import './styles/appearance-ui.css'

// 暂时只保留一套外观：切换入口已隐藏，启动时把已保存的其它外观回落到
// 冻结值，免得老用户卡在一套已经无法切回的风格上。必须在 render 之前执行，
// 这样 AppearanceProvider 的初始状态读到的就是回落后的值。
if (FROZEN_APPEARANCE) {
  try {
    if (getAppearance() !== FROZEN_APPEARANCE) saveAppearance(FROZEN_APPEARANCE)
  } catch {
    /* 存储不可用时交给 AppearanceContext 的兜底处理 */
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HelmetProvider>
      <App />
    </HelmetProvider>
  </React.StrictMode>,
)
