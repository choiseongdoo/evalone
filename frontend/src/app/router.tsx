/**
 * 앱의 라우터. 화면별 경로는 AppRoutes에 있고, 여기서는 앱 전체를 한 경로로 감싼다.
 * 이동을 막고 확인받는 기능(UnsavedChangesGuard)이 이 방식의 라우터에서만 되기 때문이다.
 * 사용 예: <RouterProvider router={createBrowserRouter(appRoutes)} /> (테스트에서는 createMemoryRouter)
 */
import type { RouteObject } from 'react-router'
import { App } from './App'
import { ErrorBoundary } from './ErrorBoundary'
import { UnsavedChangesGuard } from './UnsavedChangesGuard'

export const appRoutes: RouteObject[] = [
  {
    path: '*',
    element: (
      <ErrorBoundary>
        <App>
          <UnsavedChangesGuard />
        </App>
      </ErrorBoundary>
    ),
  },
]
