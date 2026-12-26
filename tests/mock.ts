import nock from 'nock'
import { after } from 'node:test'
nock.disableNetConnect()
nock.enableNetConnect('127.0.0.1')
after(() => {
  nock.cleanAll()
  nock.enableNetConnect()
})

export function hyperInfo(body: unknown) {
  switch ((body as { type: string }).type) {
    case 'spotMeta':
      return {
        tokens: [
          { name: 'USDC', index: 0 },
          { name: 'UBTC', index: 1 },
        ],
        universe: [{ name: '@7', index: 7, tokens: [1, 0] }],
      }
    case 'perpDexs':
      return [null]
    case 'allPerpMetas':
      return [{ universe: [] }]
    case 'maxBuilderFee':
      return 100
    case 'userRole':
      return { role: 'user' }
    case 'l2Book':
      return { coin: '@7', levels: [[{ px: '99' }], [{ px: '101' }]] }
    default:
      throw Error('Unexpected info request')
  }
}
