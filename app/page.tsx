import Game from './game'
import { loadGame } from './actions'

export const dynamic = 'force-dynamic'

export default async function Page() {
  const initial = await loadGame()
  return <Game initial={initial} />
}
