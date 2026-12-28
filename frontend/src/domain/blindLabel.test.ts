import { expect, it } from 'vitest'
import { blindVendorLabel } from './blindLabel'

it('평가 순서대로 A업체, B업체 …로 부르고 26곳을 넘으면 AA업체로 이어진다', () => {
  expect([0, 1, 2, 25, 26, 27, 51, 52, 701, 702].map(blindVendorLabel)).toEqual([
    'A업체', 'B업체', 'C업체', 'Z업체', 'AA업체', 'AB업체', 'AZ업체', 'BA업체', 'ZZ업체', 'AAA업체',
  ])
})
