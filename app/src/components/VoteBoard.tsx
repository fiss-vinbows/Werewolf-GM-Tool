import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useGameStore } from '../store/gameStore'
import { useUiStore } from '../store/uiStore'
import { PlayerName } from './PlayerName'
import { QuickCoMenu } from './QuickCoMenu'
import { MediumResultMenu } from './MediumResultMenu'
import { lockScrollIfHorizontal, startAfterHold } from './touchScroll'
import { canSpeakDuringVote, isGivingLastWords } from '../domain/speech'
import { ROLE_COLORS } from '../domain/roleColors'
import { DEFAULT_ROLE_NAMES, type Player, type PlayerId, type RoleKey, type VoteRound } from '../domain/types'
import './VoteBoard.css'

// スマートフォンの幅（600px以下）か。詰めた表示に切り替えるのに使う。
const NARROW_QUERY = '(max-width: 600px)'
function useNarrowScreen(): boolean {
  return useSyncExternalStore(
    (fn) => {
      const mq = window.matchMedia(NARROW_QUERY)
      mq.addEventListener('change', fn)
      return () => mq.removeEventListener('change', fn)
    },
    () => window.matchMedia(NARROW_QUERY).matches,
  )
}

// 投票ボード（デスクトップ版の投票中の参加者欄。ブラウザ版でも設定「投票ボード」で投票タブに出せる）。
// 同じ名簿を左右に並べ、左の名簿の右側にある「投票」ボタンを、
// 右の名簿の投票先へドラッグして投票を記録する。
//  ・投票済みの人のボタンをもう一度ドラッグすると、投票先を変えられる（投票の順番は最後になる）。
//  ・右の名簿に並んだ投票者の名前を押すと、その票を取り消す。
//  ・名前を押したままにするとクイックCOのメニューが出る（投票中のCOとして、何票目の後かも記録する）。
//  ・設定「2回タップ」のときは、「投票」をタップして投票する人を選び、投票先の行をタップして記録する。
//    クイックCOも、名前をタップして出たメニューの役職をタップして記録する。
//  ・予言者・霊媒師・狩人をCOした人の名前の両側に白丸／黒丸（狩人は○／G）を出す。
//    相手の行へドラッグすると、投票中の結果の開示として記録する（昼のCOボードと同じ記録）。
//  ・中央の投票画面の役職ラベルは、この欄の名前（投票者・投票先）にも置ける（投票中のCO）。
type JudgeKind = 'seer' | 'medium' | 'bodyguard'
type JudgeResult = 'wolf' | 'not-wolf' | 'guarded' | 'guard-success'
type JudgeDrag = { speakerId: PlayerId; kind: JudgeKind; result: JudgeResult; label: string; color: string; x: number; y: number }

// 実役職を伏せるときに、判定の丸の縁・背景に使う目立たない色（昼のCOボードと同じ）。
const NEUTRAL_COLOR = '#8a8a93'

export function VoteBoard({
  round,
  players,
  showSeatNumbers,
  hideTrueRoles = false,
  renderLead,
  compact = false,
}: {
  round: VoteRound
  // 並べ替え済みの全参加者（左右とも同じ順で並べる）。
  players: Player[]
  showSeatNumbers: boolean
  // 実役職を伏せる（判定の丸の縁の色を灰色にする）。
  hideTrueRoles?: boolean
  // 左の名簿の名前の左に出す内容（実役職の札）。
  renderLead?: (p: Player) => ReactNode
  // 詰めた表示にする（デスクトップ版の参加者欄）。右の投票先は票数だけにし、CO・結果などは左の名前の右に出す。
  // 票を入れた人の札は省き、「○票」を押している間だけ出す。スマートフォンの幅では指定がなくてもこの表示にする。
  compact?: boolean
}) {
  const narrow = useNarrowScreen()
  const isCompact = compact || narrow
  const game = useGameStore((s) => s.game)
  const castVote = useGameStore((s) => s.castVote)
  const removeVote = useGameStore((s) => s.removeVote)
  const castRemainingVotes = useGameStore((s) => s.castRemainingVotes)
  const addJudgmentByDrag = useGameStore((s) => s.addJudgmentByDrag)

  // ドラッグ中の線（ボタンの中心 → 指・マウスの位置）と、指・マウスの下の投票先。
  const [drag, setDrag] = useState<{ voterId: PlayerId; x0: number; y0: number; x: number; y: number } | null>(null)
  const [hoverTarget, setHoverTarget] = useState<PlayerId | null>(null)
  const draggingRef = useRef(false)
  // 2回タップで投票するとき、1回目のタップで選んだ投票者。
  const tapInput = useUiStore((s) => s.quickInputMode) === 'tap'
  const [pickedVoter, setPickedVoter] = useState<{ roundId: string; voterId: PlayerId } | null>(null)
  useEffect(() => {
    if (!pickedVoter) return
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPickedVoter(null)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [pickedVoter])
  // クイックCOのメニュー（名前を押した位置に出す）。
  const [flick, setFlick] = useState<{ playerId: PlayerId; x: number; y: number } | null>(null)
  const closeFlick = useCallback(() => setFlick(null), [])
  // 結果の開示のドラッグ中の丸と、指・マウスの下の相手の行。
  const [judge, setJudge] = useState<JudgeDrag | null>(null)
  const [hoverJudge, setHoverJudge] = useState<PlayerId | null>(null)
  // 霊媒師の白丸・黒丸を押しっぱなしにしたときの、処刑された人のメニュー。
  const [mediumMenu, setMediumMenu] = useState<{ speakerId: PlayerId; result: 'wolf' | 'not-wolf'; x: number; y: number } | null>(null)
  const closeMediumMenu = useCallback(() => setMediumMenu(null), [])
  // 「○票」を押している間だけ出す、投票した人の一覧（スマートフォンでは2行目の札を省くため）。
  const [votersPop, setVotersPop] = useState<{ targetId: PlayerId; x: number; y: number } | null>(null)

  const alive = players.filter((p) => p.alive)
  const isTarget = (id: PlayerId) => (round.kind === 'normal' ? alive.some((p) => p.id === id) : round.candidateIds.includes(id))
  const isVoter = (p: Player) => p.alive && (round.kind === 'normal' || !round.candidateIds.includes(p.id))
  const voterIds = players.filter(isVoter).map((p) => p.id)
  const voteOf = (id: PlayerId) => round.votes.find((v) => v.voterId === id)
  const unvotedCount = voterIds.filter((id) => !voteOf(id)).length
  // このラウンドで何番目に投票したか（投票し直した人は最後に数える）。
  const voteRank = new Map([...round.votes].sort((a, b) => a.order - b.order).map((v, i) => [v.voterId, i + 1]))
  const editable = !round.resolved
  // 選んだ投票者。ラウンドが変わった・確定した・設定を変えたときは、選んでいないことにする。
  const tapVoter =
    tapInput && editable && pickedVoter?.roundId === round.id && voterIds.includes(pickedVoter.voterId) ? pickedVoter.voterId : null
  // 中央の投票画面の役職ラベル（投票中のCO）を、この欄にも置けるようにするための目印。
  const zoneAttr = `data-votezone-${round.id}`

  // 指・マウスの下にある投票先（自分自身は除く）。
  function targetAt(x: number, y: number, voterId: PlayerId): PlayerId | null {
    const el = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest('[data-votetarget]') as HTMLElement | null
    const id = el?.dataset.votetarget ?? null
    return id && id !== voterId ? id : null
  }

  // 2回目のタップ：選んだ投票者の票を、タップした行の人に入れる。投票先にできない行では何もしない（選んだまま）。
  function castByTap(targetId: PlayerId) {
    if (!tapVoter || targetId === tapVoter || !isTarget(targetId)) return
    if (voteOf(tapVoter)?.targetId !== targetId) castVote(round.id, { voterId: tapVoter, targetId })
    setPickedVoter(null)
  }

  function startDrag(e: React.PointerEvent<HTMLButtonElement>, voterId: PlayerId) {
    if (!editable || e.button !== 0) return
    e.preventDefault()
    // スマートフォン：横へ動かし始めたら投票のドラッグ、縦ならスクロール（pointercancel で取りやめる）。
    lockScrollIfHorizontal(e)
    const r = e.currentTarget.getBoundingClientRect()
    const x0 = r.left + r.width / 2
    const y0 = r.top + r.height / 2
    draggingRef.current = true
    setDrag({ voterId, x0, y0, x: e.clientX, y: e.clientY })

    const move = (ev: PointerEvent) => {
      if (!draggingRef.current) return
      setDrag((d) => (d ? { ...d, x: ev.clientX, y: ev.clientY } : d))
      setHoverTarget(targetAt(ev.clientX, ev.clientY, voterId))
    }
    const end = (ev: PointerEvent, commit: boolean) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', key)
      draggingRef.current = false
      setDrag(null)
      setHoverTarget(null)
      if (!commit) return
      const targetId = targetAt(ev.clientX, ev.clientY, voterId)
      // 同じ相手への投票し直しは記録しない（順番だけが変わってしまうため）。
      if (targetId && voteOf(voterId)?.targetId !== targetId) castVote(round.id, { voterId, targetId })
    }
    const up = (ev: PointerEvent) => end(ev, true)
    const cancel = (ev: PointerEvent) => end(ev, false)
    // Esc でドラッグをやめる（何も記録しない）。
    const key = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') end(new PointerEvent('pointercancel'), false)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', key)
  }

  const nameOf = (id: PlayerId) => game.players.find((p) => p.id === id)
  const roleName = (r: RoleKey) => game.meta.roleNames[r] ?? DEFAULT_ROLE_NAMES[r]
  const trueColor = (p: Player | undefined) => (hideTrueRoles ? NEUTRAL_COLOR : ROLE_COLORS[p?.actualRole ?? 'villager'])

  // 結果を開示できる相手か。霊媒は処刑された人だけ。予言・護衛先は死亡者も含めて本人以外の全員（昼と同じ）。
  function canJudge(kind: JudgeKind, speakerId: PlayerId, targetId: PlayerId): boolean {
    if (targetId === speakerId) return false
    const t = nameOf(targetId)
    if (!t) return false
    return kind !== 'medium' || (!t.alive && t.death?.trueCause === 'execution')
  }

  // 指・マウスの下にある行（左右どちらの名簿でもよい）の人。開示できない相手なら null。
  function judgeTargetAt(x: number, y: number, kind: JudgeKind, speakerId: PlayerId): PlayerId | null {
    const el = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest('[data-judgedrop]') as HTMLElement | null
    const id = el?.dataset.judgedrop ?? null
    return id && canJudge(kind, speakerId, id) ? id : null
  }

  function startJudgeDrag(e: React.PointerEvent, speakerId: PlayerId, kind: JudgeKind, result: JudgeResult, label: string, color: string) {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    // スマートフォンでは少し押したままにしてから始める（すぐ動かしたらスクロール）。
    startAfterHold(e, (x0, y0) => beginJudgeDrag(speakerId, kind, result, label, color, x0, y0))
  }

  function beginJudgeDrag(speakerId: PlayerId, kind: JudgeKind, result: JudgeResult, label: string, color: string, x0: number, y0: number) {
    // 霊媒の対象は処刑された人に決まっているので、ドラッグではなく押しっぱなしのメニューで選ぶ。
    if (kind === 'medium' && (result === 'wolf' || result === 'not-wolf')) {
      setMediumMenu({ speakerId, result, x: x0, y: y0 })
      return
    }
    setJudge({ speakerId, kind, result, label, color, x: x0, y: y0 })
    const move = (ev: PointerEvent) => {
      setJudge((j) => (j ? { ...j, x: ev.clientX, y: ev.clientY } : j))
      setHoverJudge(judgeTargetAt(ev.clientX, ev.clientY, kind, speakerId))
    }
    const end = (ev: PointerEvent | null) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', key)
      setJudge(null)
      setHoverJudge(null)
      const targetId = ev ? judgeTargetAt(ev.clientX, ev.clientY, kind, speakerId) : null
      if (targetId) addJudgmentByDrag(speakerId, targetId, result, kind)
    }
    const up = (ev: PointerEvent) => end(ev)
    const cancel = () => end(null)
    const key = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') end(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', key)
  }

  // 名前の左右に出す、結果の開示の丸（予言者・霊媒師は白／黒、狩人は○／G）。COしていなければ出さない。
  // 投票済みの人は発言できないので出さない（処刑された人の遺言中は出す）。
  function judgeDots(p: Player): { left: ReactNode; right: ReactNode } {
    const co = game.coRecords.find((c) => c.playerId === p.id && c.status === 'active')
    if (!co || !canSpeakDuringVote(game, p.id)) return { left: null, right: null }
    const own = trueColor(p)
    if (co.claimedRole === 'seer' || co.claimedRole === 'medium') {
      const kind = co.claimedRole
      return {
        left: (
          <span
            className="judge-dot judge-dot-white dt-judge-dot"
            style={{ borderColor: own }}
            title={kind === 'medium' ? '白丸を押したまま、処刑された人を選んで離すと霊媒の結果（人狼ではない）を開示' : `白丸を相手の行へドラッグして、${roleName(kind)}の結果（人狼ではない）を開示（縁の色はこの人の真の役職）`}
            onPointerDown={(e) => startJudgeDrag(e, p.id, kind, 'not-wolf', '白', '#f2efe6')}
          />
        ),
        right: (
          <span
            className="judge-dot judge-dot-black dt-judge-dot"
            style={{ borderColor: own }}
            title={kind === 'medium' ? '黒丸を押したまま、処刑された人を選んで離すと霊媒の結果（人狼）を開示' : `黒丸を相手の行へドラッグして、${roleName(kind)}の結果（人狼）を開示（縁の色はこの人の真の役職）`}
            onPointerDown={(e) => startJudgeDrag(e, p.id, kind, 'wolf', '黒', '#1b1b1f')}
          />
        ),
      }
    }
    if (co.claimedRole === 'bodyguard') {
      return {
        left: (
          <span
            className="judge-dot dt-judge-dot"
            style={{ background: own }}
            title="○を相手の行へドラッグして、護衛した先を開示（丸の背景色はこの人の真の役職）"
            onPointerDown={(e) => startJudgeDrag(e, p.id, 'bodyguard', 'guarded', '○', own)}
          >
            ○
          </span>
        ),
        right: (
          <span
            className="judge-dot judge-dot-guard-success dt-judge-dot"
            style={{ background: own }}
            title="Gを相手の行へドラッグして、護衛に成功した先を開示（丸の背景色はこの人の真の役職）"
            onPointerDown={(e) => startJudgeDrag(e, p.id, 'bodyguard', 'guard-success', 'G', own)}
          >
            G
          </span>
        ),
      }
    }
    return { left: null, right: null }
  }

  // その人がもらった結果（予言・霊媒の白黒、護衛の○・G）を、開示した順に並べる。
  function receivedJudgments(p: Player): ReactNode {
    const claims = game.resultClaims
      .filter((c) => c.targetId === p.id && !c.retracted && (c.kind === 'seer' || c.kind === 'medium' || c.kind === 'guard'))
      .sort((a, b) => a.eventOrder - b.eventOrder)
    if (claims.length === 0) return null
    return (
      <span className="dt-judge-history">
        {claims.map((c) => {
          const speaker = nameOf(c.speakerId)
          const binary = c.kind !== 'guard'
          const kindLabel = c.kind === 'guard' ? roleName('bodyguard') : roleName(c.kind as RoleKey)
          const resultLabel = binary ? (c.result === 'wolf' ? '人狼' : '人狼ではない') : c.result === 'guard-success' ? '護衛成功' : '護衛'
          return (
            <span
              key={c.id}
              className={`judge-history-dot${binary ? (c.result === 'wolf' ? ' judge-dot-black' : ' judge-dot-white') : ''}`}
              style={binary ? { borderColor: trueColor(speaker) } : { background: trueColor(speaker) }}
              title={`${speaker?.displayName ?? ''}（${kindLabel}）の結果：${resultLabel}`}
            >
              {!binary && (c.result === 'guard-success' ? 'G' : '○')}
            </span>
          )
        })}
      </span>
    )
  }

  // 今日の遺言で勧められた襲撃先なら、勧めた人の名前（クイックCOの「推奨襲撃先」で記録）。
  const suggestedBy = (p: Player): string | null => {
    const names = (game.attackSuggestions ?? [])
      .filter((a) => a.day === game.day && a.targetId === p.id)
      .map((a) => nameOf(a.speakerId)?.displayName ?? '')
    return names.length > 0 ? names.join('・') : null
  }

  // 名前の右に出す、今COしている役職（実役職を隠しても分かるように文字で出す）。
  const coLabel = (p: Player) => {
    const co = game.coRecords.find((c) => c.playerId === p.id && c.status === 'active')
    return co ? (
      <span className="co-label" style={{ ['--co-color' as string]: ROLE_COLORS[co.claimedRole] }} title="今COしている役職">
        {roleName(co.claimedRole)}
      </span>
    ) : null
  }

  // 名前を押したら、クイックCOのメニューを出す。話せない人（遺言中でない死亡者）でも、COがあれば誤記取消のために出す。
  const quickCoProps = (p: Player) => {
    const activeCo = game.coRecords.find((c) => c.playerId === p.id && c.status === 'active')
    // 遺言で人狼・狂人をCOした処刑者がいれば、生存者のメニューに「推奨襲撃先」が出る（投票済みでも出す）。
    const lastWords = game.players.find((x) => isGivingLastWords(game, x.id))
    const lastWordsCo = lastWords && game.coRecords.find((c) => c.playerId === lastWords.id && c.status === 'active')
    const suggestable = p.alive && (lastWordsCo?.claimedRole === 'wolf' || lastWordsCo?.claimedRole === 'madman')
    // 投票済みの人は発言できない。COがあれば誤記取消のために出す。
    if (!canSpeakDuringVote(game, p.id) && !activeCo && !suggestable) return {}
    return {
      className: 'dt-player-name dt-quickco',
      title: `${p.displayName}${activeCo ? `（CO中）` : ''}　クイックCO：${tapInput ? 'タップして、COする役職をタップ' : '押したまま、COする役職の方向へずらして離す'}`,
      style: activeCo ? { ['--co-color' as string]: ROLE_COLORS[activeCo.claimedRole] } : undefined,
      'data-co': activeCo ? 'on' : undefined,
      onClick: tapInput ? (e: React.MouseEvent) => setFlick({ playerId: p.id, x: e.clientX, y: e.clientY }) : undefined,
      onPointerDown: (e: React.PointerEvent) => {
        if (tapInput || e.button !== 0) return
        e.preventDefault()
        e.stopPropagation()
        // スマートフォンでは少し押したままにしてからメニューを出す（すぐ動かしたらスクロール）。
        startAfterHold(e, (x, y) => setFlick({ playerId: p.id, x, y }))
      },
    }
  }
  const roleColor = (p: Player) => (p.actualRole ? ROLE_COLORS[p.actualRole] : 'var(--btn-border)')

  return (
    <div className={`dt-vote-board${isCompact ? ' dt-vote-compact' : ''}`}>
      <div className="dt-vote-head">
        <span>投票する人</span>
        <span />
        <span>投票先</span>
      </div>
      <ol className="dt-vote-rows">
        {players.map((p) => {
          const voter = isVoter(p)
          const vote = voteOf(p.id)
          const votedTarget = vote ? nameOf(vote.targetId) : undefined
          const target = isTarget(p.id)
          const votesFor = round.votes.filter((v) => v.targetId === p.id).sort((a, b) => a.order - b.order)
          const dragging = drag?.voterId === p.id || tapVoter === p.id
          const tapTarget = tapVoter !== null && target && tapVoter !== p.id
          const dots = judgeDots(p)
          const judgeOk = judge ? canJudge(judge.kind, judge.speakerId, p.id) : false
          // 処刑された人の遺言中は、右の投票先の名前を薄暗くせずに残し、遺言のCO（クイックCO）に使う。
          const lastWords = isGivingLastWords(game, p.id)
          const targetDim = !target && !lastWords
          return (
            <li
              key={p.id}
              // 結果の開示の丸は、この行（左右どちらの名簿でも）に置く。
              data-judgedrop={p.id}
              className={`dt-vote-row${hoverJudge === p.id ? ' dt-judge-hover' : ''}${judge && !judgeOk ? ' dt-judge-off' : ''}${
                tapTarget ? ' dt-tap-target' : ''
              }`}
              // 投票先を選んでいる間は、行のどこをタップしても投票先の指定にする（名前のクイックCO・結果の丸・票の取り消しは動かさない）。
              // 「投票」ボタンだけは、投票する人の選び直し・取りやめに使う。
              onPointerDownCapture={(e) => {
                if (tapVoter && !(e.target as HTMLElement).closest('.dt-vote-btn')) e.stopPropagation()
              }}
              onClickCapture={(e) => {
                if (!tapVoter || (e.target as HTMLElement).closest('.dt-vote-btn')) return
                e.stopPropagation()
                castByTap(p.id)
              }}
            >
              {/* 左：投票する人（死亡者は左側だけ薄暗くする） */}
              <div
                className={`dt-vote-voter${voter ? '' : ' dt-vote-off'}${p.alive ? '' : ' dt-player-dead'}${lastWords ? ' dt-voter-lastwords' : ''}`}
                {...(p.alive ? { [zoneAttr]: p.id } : {})}
              >
                {showSeatNumbers && <span className="dt-seat">{p.registrationOrder}</span>}
                {renderLead?.(p)}
                {/* 丸と名前はひとまとまりにして、入りきらないときはまとめて2行目へ折り返す。 */}
                <span className={`dt-vote-namegroup${dots.left ? ' has-dots' : ''}`}>
                  {dots.left}
                  <span
                    title={p.displayName}
                    {...quickCoProps(p)}
                    className={`${quickCoProps(p).className ?? 'dt-player-name'}${lastWords ? ' dt-lastwords-narrow' : ''}`}
                  >
                    <PlayerName player={p} />
                  </span>
                  {dots.right}
                </span>
                {/* スマートフォンの幅では、投票先の欄に出しているCO・襲撃推奨・もらった結果をこちらに出す（投票先の欄は票数だけにする）。 */}
                {(() => {
                  const co = coLabel(p)
                  const by = suggestedBy(p)
                  const judged = receivedJudgments(p)
                  if (!co && !by && !judged) return null
                  return (
                    <span className="dt-voter-extras">
                      {co}
                      {by && (
                        <span className="dt-suggest-tag" title={`${by}が遺言で勧めた襲撃先（取り消しはクイックCOの「推奨取消」）`}>
                          襲推
                        </span>
                      )}
                      {judged}
                    </span>
                  )
                })()}
              </div>
              {/* 名簿の右側の投票ボタン */}
              <div className="dt-vote-btn-cell">
                {voter && (
                  <button
                    className={`dt-vote-btn${vote ? ' voted' : ''}${dragging ? ' dragging' : ''}`}
                    disabled={!editable}
                    title={
                      tapVoter === p.id
                        ? '投票先の行をタップして投票（もう一度押すと取りやめ）'
                        : vote
                          ? `${votedTarget?.displayName ?? ''} に投票済み（${tapInput ? 'タップ' : 'ドラッグ'}で投票先を変える）`
                          : tapInput
                            ? 'タップしてから、投票先の行をタップして投票'
                            : '右の名簿の投票先へドラッグして投票'
                    }
                    aria-pressed={tapInput ? tapVoter === p.id : undefined}
                    onPointerDown={tapInput ? undefined : (e) => startDrag(e, p.id)}
                    onClick={
                      tapInput ? () => setPickedVoter(tapVoter === p.id ? null : { roundId: round.id, voterId: p.id }) : undefined
                    }
                  >
                    {tapVoter === p.id ? '選択' : vote ? '済' : '投票'}
                  </button>
                )}
              </div>
              {/* 右：投票先（同じ名簿） */}
              <div
                className={`dt-vote-target${targetDim ? ' dt-vote-off' : ''}${hoverTarget === p.id ? ' drop-hover' : ''}${
                  dragging ? ' dt-vote-self' : ''
                }`}
                {...(target ? { 'data-votetarget': p.id, [zoneAttr]: p.id } : {})}
                style={{ ['--target-color' as string]: roleColor(p) }}
              >
                <div className="dt-vote-target-head">
                  {showSeatNumbers && <span className="dt-seat">{p.registrationOrder}</span>}
                  {/* 右の欄は幅が狭いので、死亡の印（処2など）は出さない（左の欄に出ている）。
                      遺言中の人は、文字の印の代わりに名前を黄色の点線の枠で囲む。 */}
                  <span
                    {...quickCoProps(p)}
                    className={`${quickCoProps(p).className ?? 'dt-player-name'} dt-target-name${lastWords ? ' dt-lastwords-name' : ''}`}
                    title={lastWords ? `${p.displayName}（遺言中：${tapInput ? 'タップ' : '押したままに'}すると遺言のCOを記録）` : quickCoProps(p).title}
                  >
                    {/* スマートフォンでは名前を省き（同じ行の左に出ている）、遺言中の人だけ「遺言」と出す。 */}
                    <span className="dt-target-name-text">
                      {p.displayName}
                      {p.isAi && <span className="chip-ai">AI</span>}
                    </span>
                    <span className="dt-target-lastwords-mark">遺言</span>
                  </span>
                  {coLabel(p)}
                  {suggestedBy(p) && (
                    <span className="dt-suggest-tag" title={`${suggestedBy(p)}が遺言で勧めた襲撃先（取り消しはクイックCOの「推奨取消」）`}>
                      襲推
                    </span>
                  )}
                  {receivedJudgments(p)}
                  {votesFor.length > 0 && (
                    // 投票先でない人（処刑された人など）の票数は、2行目の札を省くスマートフォンでだけ出す。
                    <span
                      className={`dt-vote-count${target ? '' : ' dt-vote-count-narrow-only'}`}
                      title="押している間、投票した人を表示"
                      onPointerDown={(e) => {
                        if (e.button !== 0) return
                        e.preventDefault()
                        e.stopPropagation()
                        startAfterHold(e, (x, y) => {
                          setVotersPop({ targetId: p.id, x, y })
                          const close = () => {
                            setVotersPop(null)
                            window.removeEventListener('pointerup', close)
                            window.removeEventListener('pointercancel', close)
                          }
                          window.addEventListener('pointerup', close)
                          window.addEventListener('pointercancel', close)
                        })
                      }}
                    >
                      {votesFor.length}票
                    </span>
                  )}
                </div>
                {/* 2行目：票を入れた人。どの行にも最初から1行分の場所を取っておき、折り返さずに横スクロールにする
                    （折り返すと票が増えるたびに行が高くなり、下の行がずれてしまうため）。
                    票の数が変わったときだけ、いちばん新しい票が見えるよう右端までスクロールする。 */}
                <div
                  className="dt-vote-voters"
                  ref={(el) => {
                    if (!el || el.dataset.count === String(votesFor.length)) return
                    el.dataset.count = String(votesFor.length)
                    el.scrollLeft = el.scrollWidth
                  }}
                  onWheel={(e) => {
                    // 縦ホイールでも横にスクロールできるようにする。
                    if (e.deltaY !== 0) e.currentTarget.scrollLeft += e.deltaY
                  }}
                >
                  {votesFor.map((v) => {
                    const vp = nameOf(v.voterId)
                    return (
                      <span
                        key={v.voterId}
                        // 投票者の名前に役職ラベルを置くと、その投票者本人のCOとして記録する（中央の投票画面と同じ）。
                        data-voterco={v.voterId}
                        className={`dt-vote-voter-chip${editable ? ' removable' : ''}`}
                        style={vp ? { borderColor: roleColor(vp) } : undefined}
                        title={`このラウンドで${voteRank.get(v.voterId)}番目に投票${editable ? '（押すと取り消し）' : ''}`}
                        onClick={() => editable && removeVote(round.id, v.voterId)}
                      >
                        {voteRank.get(v.voterId)}. {vp?.displayName}
                      </span>
                    )
                  })}
                  {/* 決選投票の一括投票も2行目に置き、行の高さを変えない。 */}
                  {editable && round.kind !== 'normal' && target && unvotedCount > 0 && (
                    <button
                      className="dt-vote-bulk"
                      title={`まだ投票していない${unvotedCount}人を、まとめて${p.displayName}に投票する`}
                      onClick={() => castRemainingVotes(round.id, voterIds, p.id)}
                    >
                      残り{unvotedCount}人を一括
                    </button>
                  )}
                </div>
              </div>
            </li>
          )
        })}
      </ol>
      <p className="dt-vote-foot">
        {round.resolved
          ? 'この投票は確定済みです。'
          : tapVoter
            ? `${nameOf(tapVoter)?.displayName ?? ''} の投票先の行をタップ。「選択」をもう一度押すと取りやめ。`
            : unvotedCount > 0
              ? `未投票 ${unvotedCount}人　${tapInput ? '「投票」をタップしてから、投票先の行をタップ' : '「投票」を右の名簿の投票先へドラッグ'}。${isCompact ? '' : '投票者の名前を押すと取り消し。'}`
              : '全員の投票が済みました。中央の「この結果で確定」で確定します。'}
      </p>
      {votersPop &&
        (() => {
          const list = round.votes.filter((v) => v.targetId === votersPop.targetId).sort((a, b) => a.order - b.order)
          // 指で隠れないよう、押した位置の上に出す（画面の端では内側へ寄せる）。
          const left = Math.min(Math.max(votersPop.x - 90, 6), window.innerWidth - 186)
          return (
            <div className="dt-voters-pop" style={{ left, bottom: window.innerHeight - votersPop.y + 24 }}>
              <div className="dt-voters-pop-title">{nameOf(votersPop.targetId)?.displayName} に投票した人</div>
              {list.map((v) => {
                const vp = nameOf(v.voterId)
                return (
                  <span key={v.voterId} className="dt-vote-voter-chip" style={vp ? { borderColor: roleColor(vp) } : undefined}>
                    {voteRank.get(v.voterId)}. {vp?.displayName}
                  </span>
                )
              })}
            </div>
          )
        })()}
      {mediumMenu && (
        <MediumResultMenu
          speakerId={mediumMenu.speakerId}
          result={mediumMenu.result}
          x={mediumMenu.x}
          y={mediumMenu.y}
          onClose={closeMediumMenu}
        />
      )}
      {flick && <QuickCoMenu playerId={flick.playerId} x={flick.x} y={flick.y} duringVote onClose={closeFlick} />}
      {judge && (
        <div className="co-chip chip-ghost" style={{ left: judge.x, top: judge.y, background: judge.color, color: judge.label === '白' ? '#1b1b1f' : undefined }}>
          {judge.label}
        </div>
      )}
      {drag && (
        <svg className="dt-vote-line" aria-hidden="true">
          <line x1={drag.x0} y1={drag.y0} x2={drag.x} y2={drag.y} />
          <circle cx={drag.x} cy={drag.y} r={5} />
        </svg>
      )}
    </div>
  )
}
