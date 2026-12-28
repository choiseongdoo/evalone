/** A-13 업체 관리: 업체 기본정보(상호, 사업자등록번호, 담당자)를 등록한다. 여러 부서가 함께 쓰는 자료라 수정은 전체관리자만 한다. */
import { useMemo, useState } from 'react'
import { api } from '../../api'
import { useAuth } from '../../app'
import type { Vendor } from '../../domain/types'
import { matchesKeyword } from '../../features/masters/formHelpers'
import { VendorFormModal } from '../../features/masters/vendors/VendorFormModal'
import '../../features/masters/masters.css'
import { useApiQuery } from '../../hooks'
import { Button, Card, Field, formatDate, PageHeader, QueryView, Table, TextInput } from '../../ui'
import type { TableColumn } from '../../ui'

export default function VendorsPage() {
  const { user } = useAuth()
  const canEdit = user?.role === 'ADMIN'
  const vendorsQuery = useApiQuery(() => api.listVendors(), [])
  const [keyword, setKeyword] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Vendor | null>(null)

  const filtered = useMemo(
    () =>
      (vendorsQuery.data ?? []).filter((row) =>
        matchesKeyword(keyword, [row.name, row.businessNo, row.ceoName, row.contactName]),
      ),
    [vendorsQuery.data, keyword],
  )

  function open(vendor: Vendor | null) {
    setEditing(vendor)
    setFormOpen(true)
  }

  const columns: TableColumn<Vendor>[] = [
    { key: 'name', header: '상호', render: (row) => row.name },
    { key: 'businessNo', header: '사업자등록번호', nowrap: true, render: (row) => row.businessNo ?? '-' },
    { key: 'ceoName', header: '대표자', nowrap: true, render: (row) => row.ceoName ?? '-' },
    { key: 'contactName', header: '담당자', nowrap: true, render: (row) => row.contactName ?? '-' },
    { key: 'contactPhone', header: '담당자 연락처', nowrap: true, render: (row) => row.contactPhone ?? '-' },
    { key: 'contactEmail', header: '담당자 이메일', render: (row) => row.contactEmail ?? '-' },
    { key: 'createdAt', header: '등록일', nowrap: true, render: (row) => formatDate(row.createdAt) },
  ]
  if (canEdit) {
    columns.push({
      key: 'actions',
      header: '관리',
      nowrap: true,
      render: (row) => (
        <Button size="sm" onClick={() => open(row)}>
          수정
        </Button>
      ),
    })
  }

  return (
    <div className="stack">
      <PageHeader
        title="업체 관리"
        description={
          (canEdit
            ? '업체 기본정보를 등록·수정합니다.'
            : '업체 기본정보를 보고 등록합니다. 여러 부서가 함께 쓰는 자료라 수정은 전체관리자가 합니다.') +
          ' 사업에 참가업체로 지정하는 일은 각 사업의 참가업체·제안서 탭에서 합니다.'
        }
        actions={
          <Button variant="primary" onClick={() => open(null)}>
            업체 등록
          </Button>
        }
      />

      <QueryView query={vendorsQuery} loadingLabel="업체 목록을 불러오는 중입니다">
        {(vendors) => (
          <Card>
            <div className="stack">
              <div className="masters-filter">
                <Field label="검색" hint="상호, 사업자등록번호, 대표자, 담당자">
                  <TextInput value={keyword} onChange={setKeyword} type="search" placeholder="검색어" />
                </Field>
              </div>
              <p className="text-muted text-sm">
                {filtered.length === vendors.length ? `전체 ${vendors.length}곳` : `전체 ${vendors.length}곳 중 ${filtered.length}곳`}
              </p>
              <Table
                caption="업체"
                columns={columns}
                rows={filtered}
                rowKey={(row) => row.id}
                stickyFirstColumn
                empty={vendors.length === 0 ? '등록된 업체가 없습니다.' : '조건에 맞는 업체가 없습니다.'}
              />
            </div>
          </Card>
        )}
      </QueryView>

      <VendorFormModal open={formOpen} editing={editing} onClose={() => setFormOpen(false)} />
    </div>
  )
}
