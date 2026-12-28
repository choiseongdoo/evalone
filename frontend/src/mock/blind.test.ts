/**
 * 업체명 블라인드(AGENTS.md 5장 11번): 참가업체가 2곳 이상이면 평가위원에게 내려보내는 값에 업체명이 없다.
 * 이해충돌 확인서를 쓰는 동안의 업체 목록만 예외다.
 */
import { describe, expect, it } from 'vitest'
import type { Api } from '../api/contract'
import { expectApiError, openBrowser } from './testkit'

const PROJECT = 1
const REAL_NAMES = /가나정보기술|다라시스템즈|마바소프트/

/** 평가위원이 조회로 받는 것 전부 */
async function everythingSeenBy(evaluator: Api): Promise<string> {
  const view = await evaluator.getMyProject(PROJECT)
  const opened = []
  for (const vendor of view.vendors) for (const proposal of vendor.proposals) opened.push(await evaluator.openProposal(proposal.id))
  return JSON.stringify([view, opened, await evaluator.listMyProjects(), await evaluator.checkSubmit(PROJECT), await evaluator.listChangeRequests()])
}

/** 평가위원1의 서약 2종. 서약을 마쳐야 제안서 목록을 받는다. */
async function signAll(evaluator: Api): Promise<void> {
  for (const template of (await evaluator.getMyProject(PROJECT)).pledgeTemplates) {
    await evaluator.signPledge(PROJECT, template.pledgeType, {
      templateId: template.id,
      signerName: '평가위원1',
      ...(template.pledgeType === 'CONFLICT' ? { hasConflict: false, conflictDetail: null } : {}),
    })
  }
}

describe('업체명 블라인드', () => {
  it('조회, 점검, 저장, 제출, 변경 요청의 응답과 오류에 업체명이 없고, 관리자에게는 그대로 보인다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const submitted = await browser.as('eval1')
    const writing = await browser.as('eval6')

    const seen = await everythingSeenBy(writing)
    expect(seen).toContain('A업체_제안서.html')
    expect(seen).toMatch(/B업체의 '/)
    expect(seen).not.toMatch(REAL_NAMES)

    const failed = await expectApiError(writing.submit(PROJECT), 'CHECK_FAILED')
    expect(JSON.stringify([failed.message, failed.details])).not.toMatch(REAL_NAMES)
    const saved = await writing.saveOverallComment(PROJECT, 2, '의견')
    expect(JSON.stringify(saved)).not.toMatch(REAL_NAMES)

    const mine = await submitted.getMyProject(PROJECT)
    const requested = await submitted.createChangeRequest(mine.evaluations[1].id, '점수를 잘못 골랐습니다.')
    expect(requested.vendorName).toBe('B업체')
    expect(await everythingSeenBy(submitted)).not.toMatch(REAL_NAMES)

    expect((await admin.listChangeRequests({ projectId: PROJECT }))[0].vendorName).toBe('다라시스템즈')
    expect((await admin.approveChangeRequest(requested.request.id, '확인함')).vendorName).toBe('다라시스템즈')
    await submitted.submit(PROJECT)
    const logs = JSON.stringify(await admin.listAuditLogs({ projectId: PROJECT }))
    expect(logs).toContain('다라시스템즈')
    expect(logs).not.toContain('B업체')
    expect((await admin.listProjectVendors(PROJECT)).map((row) => row.evaluatorLabel)).toEqual(['A업체', 'B업체', 'C업체'])
  })

  it('업체를 제외해 한 곳만 남아도 글자가 바뀌거나 업체명이 드러나지 않는다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const evaluator = await browser.as('eval6')
    await admin.excludeProjectVendor(1, '입찰 포기')
    expect((await evaluator.getMyProject(PROJECT)).vendors.map((row) => row.vendorName)).toEqual(['B업체', 'C업체'])
    await admin.excludeProjectVendor(2, '입찰 포기')
    expect((await evaluator.getMyProject(PROJECT)).vendors.map((row) => row.vendorName)).toEqual(['C업체'])
    expect(await everythingSeenBy(evaluator)).not.toMatch(REAL_NAMES)
  })

  it('이해충돌 확인서를 쓰는 동안에만 업체명을 이름순으로 주고, 제외된 업체도 넣는다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    // 평가 순서와 이름순이 다르게 한다: A업체 = 마바소프트
    await admin.reorderProjectVendors(PROJECT, [3, 1, 2])
    await admin.openProject(PROJECT)
    await admin.excludeProjectVendor(1, '입찰 포기')
    await admin.excludeProjectVendor(2, '입찰 포기')
    const evaluator = await browser.as('eval1')
    const start = await evaluator.getMyProject(PROJECT)
    expect(JSON.stringify(start)).not.toMatch(REAL_NAMES)
    const sign = (pledgeType: 'SECURITY' | 'CONFLICT', extra = {}) =>
      evaluator.signPledge(PROJECT, pledgeType, {
        templateId: start.pledgeTemplates.find((row) => row.pledgeType === pledgeType)!.id,
        signerName: '평가위원1',
        ...extra,
      })
    const during = await sign('SECURITY')
    expect(during.conflictVendorNames).toEqual(['가나정보기술', '다라시스템즈', '마바소프트'])
    expect(JSON.stringify({ ...during, conflictVendorNames: [] })).not.toMatch(REAL_NAMES)
    const after = await sign('CONFLICT', { hasConflict: false, conflictDetail: null })
    expect(after.vendors.map((row) => row.vendorName)).toEqual(['A업체'])
    expect(JSON.stringify(after)).not.toMatch(REAL_NAMES)
  })

  it('같은 종류의 제안서가 여러 개면 번호를 붙이고, 비공개 파일은 세지 않는다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const upload = (name: string, visible: boolean) => admin.uploadProposal(1, new File(['x'], name, { type: 'application/pdf' }), 'ETC', visible)
    await upload('가나정보기술 비공개.pdf', false)
    await upload('가나정보기술 실적.pdf', true)
    await upload('가나정보기술 별첨.가나정보기술', true)
    await admin.openProject(PROJECT)
    const evaluator = await browser.as('eval1')
    await signAll(evaluator)
    const names = (await evaluator.getMyProject(PROJECT)).vendors[0].proposals.map((row) => row.originalName)
    expect(names).toEqual(['A업체_제안서.html', 'A업체_기타_1.pdf', 'A업체_기타_2'])
  })

  it('참가업체가 1곳이면 업체명과 파일 이름을 그대로 보여준다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    await admin.removeProjectVendor(2)
    await admin.removeProjectVendor(3)
    expect((await admin.listProjectVendors(PROJECT))[0].evaluatorLabel).toBeNull()
    await admin.openProject(PROJECT)
    const evaluator = await browser.as('eval1')
    await signAll(evaluator)
    const view = await evaluator.getMyProject(PROJECT)
    expect(view).toMatchObject({ vendorsBlinded: false, vendors: [{ vendorName: '가나정보기술', proposals: [{ originalName: '가나정보기술_제안서.html' }] }] })
    expect((await evaluator.openProposal(view.vendors[0].proposals[0].id)).fileName).toBe('가나정보기술_제안서.html')
  })
})
