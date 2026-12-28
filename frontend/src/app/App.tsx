/** 앱 본체. 라우터 안에 둔다. 사용 예: <BrowserRouter><App /></BrowserRouter> (테스트에서는 MemoryRouter) */
import { UiProviders } from '../ui/UiProviders'
import { AppRoutes } from './AppRoutes'
import { AuthProvider } from './AuthProvider'

export function App() {
  return (
    <UiProviders>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </UiProviders>
  )
}
