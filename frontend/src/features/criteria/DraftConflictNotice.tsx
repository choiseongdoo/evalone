/**
 * 고치는 동안 다른 관리자가 같은 내용을 저장했다는 알림. 사용 예: {draft.conflict && <DraftConflictNotice onLoad={draft.reset} />}
 * 칸별로 저장하는 표에서는 cells에 겹친 칸의 이름을 준다.
 */
import { useEffect, useRef } from 'react'
import { Button, Notice, useToast } from '../../ui'

export function DraftConflictNotice({ onLoad, cells }: { onLoad: () => void; cells?: string[] }) {
  const toast = useToast()
  const told = useRef(false)
  // 구역이 길면 안내가 화면 밖에 있을 수 있어 한 번은 알림으로도 띄운다.
  useEffect(() => {
    if (told.current) return
    told.current = true
    toast.info('고치는 동안 다른 관리자가 저장했습니다. 고치던 구역 위쪽의 안내를 확인하세요.')
  }, [toast])

  return (
    <Notice
      tone="warning"
      title="고치는 동안 다른 관리자가 이 내용을 저장했습니다"
      actions={
        <Button size="sm" onClick={onLoad}>
          저장된 내용 불러오기
        </Button>
      }
    >
      {cells === undefined ? (
        <>
          지금 화면에는 내가 입력한 내용이 남아 있습니다. [저장된 내용 불러오기]를 누르면 내 입력이 사라지고 새로 저장된
          내용이 나옵니다. 이대로 저장하면 내 입력이 새로 저장된 내용을 덮어씁니다.
        </>
      ) : (
        <>
          겹친 칸: {cells.join(', ')}. 내가 고친 값은 남아 있고, 고치지 않은 값은 새로 저장된 값으로 바뀌었습니다. [저장된 내용
          불러오기]를 누르면 겹친 칸의 내 입력이 사라지고 새로 저장된 내용이 나옵니다. 이대로 저장하면 내가 고친 값이 새로
          저장된 값을 덮어씁니다.
        </>
      )}
    </Notice>
  )
}
