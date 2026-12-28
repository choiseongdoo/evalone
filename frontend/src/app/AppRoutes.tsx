/**
 * 전체 경로(docs/01-menu.md). 화면 파일은 React.lazy로 나눠 불러온다.
 * App이 AppRoutes를 그리고, 라우터는 router.tsx에 있다.
 */
import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router'
import { Spinner } from '../ui/Spinner'
import { AdminLayout } from './AdminLayout'
import { EvalLayout } from './EvalLayout'
import { GuestOnly, RequireAuth, RequireRole, RoleHome } from './guards'
import { NotFoundPage } from './NotFoundPage'
import { ProjectLayout } from './ProjectLayout'

// 공통
const LoginPage = lazy(() => import('../pages/LoginPage'))
const PasswordPage = lazy(() => import('../pages/PasswordPage'))

// 관리자
const DashboardPage = lazy(() => import('../pages/admin/DashboardPage'))
const ProjectListPage = lazy(() => import('../pages/admin/ProjectListPage'))
const ProjectNewPage = lazy(() => import('../pages/admin/ProjectNewPage'))
const InfoTab = lazy(() => import('../pages/admin/project/InfoTab'))
const CriteriaTab = lazy(() => import('../pages/admin/project/CriteriaTab'))
const VendorsTab = lazy(() => import('../pages/admin/project/VendorsTab'))
const EvaluatorsTab = lazy(() => import('../pages/admin/project/EvaluatorsTab'))
const BaseScoresTab = lazy(() => import('../pages/admin/project/BaseScoresTab'))
const ProgressTab = lazy(() => import('../pages/admin/project/ProgressTab'))
const ResultsTab = lazy(() => import('../pages/admin/project/ResultsTab'))
const ChangesTab = lazy(() => import('../pages/admin/project/ChangesTab'))
const ReportsTab = lazy(() => import('../pages/admin/project/ReportsTab'))
const EvaluatorsPage = lazy(() => import('../pages/admin/EvaluatorsPage'))
const VendorsPage = lazy(() => import('../pages/admin/VendorsPage'))
const PledgeTemplatesPage = lazy(() => import('../pages/admin/PledgeTemplatesPage'))
const PriceFormulasPage = lazy(() => import('../pages/admin/PriceFormulasPage'))
const ChangeRequestsPage = lazy(() => import('../pages/admin/ChangeRequestsPage'))
const DepartmentsPage = lazy(() => import('../pages/admin/DepartmentsPage'))
const AccountsPage = lazy(() => import('../pages/admin/AccountsPage'))
const AuditLogsPage = lazy(() => import('../pages/admin/AuditLogsPage'))

// 평가위원
const MyProjectsPage = lazy(() => import('../pages/eval/MyProjectsPage'))
const EvalProjectLayout = lazy(() => import('../pages/eval/EvalProjectLayout'))
const PledgePage = lazy(() => import('../pages/eval/PledgePage'))
const GuidePage = lazy(() => import('../pages/eval/GuidePage'))
const EvaluatePage = lazy(() => import('../pages/eval/EvaluatePage'))
const ReviewPage = lazy(() => import('../pages/eval/ReviewPage'))
const DonePage = lazy(() => import('../pages/eval/DonePage'))
const ChangeRequestPage = lazy(() => import('../pages/eval/ChangeRequestPage'))

export function AppRoutes() {
  return (
    <Suspense fallback={<Spinner block />}>
      <Routes>
        <Route path="/" element={<RoleHome />} />

        {/* 공통 */}
        <Route element={<GuestOnly />}>
          <Route path="/login" element={<LoginPage />} />
        </Route>
        <Route element={<RequireAuth />}>
          <Route path="/password" element={<PasswordPage />} />
        </Route>

        {/* 관리자 화면. 전체관리자와 부서관리자가 함께 쓴다. */}
        <Route path="/admin" element={<RequireRole roles={['ADMIN', 'DEPT_ADMIN']} />}>
          <Route element={<AdminLayout />}>
            <Route index element={<DashboardPage />} />
            <Route path="projects" element={<ProjectListPage />} />
            <Route path="projects/new" element={<ProjectNewPage />} />
            <Route path="projects/:id" element={<ProjectLayout />}>
              <Route index element={<Navigate to="info" replace />} />
              <Route path="info" element={<InfoTab />} />
              <Route path="criteria" element={<CriteriaTab />} />
              <Route path="vendors" element={<VendorsTab />} />
              <Route path="evaluators" element={<EvaluatorsTab />} />
              <Route path="base-scores" element={<BaseScoresTab />} />
              <Route path="progress" element={<ProgressTab />} />
              <Route path="results" element={<ResultsTab />} />
              <Route path="changes" element={<ChangesTab />} />
              <Route path="reports" element={<ReportsTab />} />
            </Route>
            <Route path="evaluators" element={<EvaluatorsPage />} />
            <Route path="vendors" element={<VendorsPage />} />
            <Route path="pledge-templates" element={<PledgeTemplatesPage />} />
            <Route path="price-formulas" element={<PriceFormulasPage />} />
            <Route path="change-requests" element={<ChangeRequestsPage />} />
            {/* 시스템 관리는 전체관리자만. 부서관리자가 주소로 들어오면 /admin 으로 보낸다. */}
            <Route element={<RequireRole roles={['ADMIN']} />}>
              <Route path="departments" element={<DepartmentsPage />} />
              <Route path="accounts" element={<AccountsPage />} />
              <Route path="audit-logs" element={<AuditLogsPage />} />
            </Route>
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>

        {/* 평가위원 화면 */}
        <Route path="/eval" element={<RequireRole roles={['EVALUATOR']} />}>
          <Route element={<EvalLayout />}>
            <Route index element={<MyProjectsPage />} />
            {/* 단계 표시줄은 EvalProjectLayout이 그린다. 단계 없이 들어오면(index) 그 틀이 알맞은 단계로 보낸다. */}
            <Route path="projects/:id" element={<EvalProjectLayout />}>
              <Route index element={null} />
              <Route path="pledge" element={<PledgePage />} />
              <Route path="guide" element={<GuidePage />} />
              <Route path="vendors/:pvId" element={<EvaluatePage />} />
              <Route path="review" element={<ReviewPage />} />
              <Route path="done" element={<DonePage />} />
              <Route path="change-request" element={<ChangeRequestPage />} />
            </Route>
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  )
}
