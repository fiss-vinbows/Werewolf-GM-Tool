import type { ReactNode } from 'react'
import { HelpNote } from './HelpNote'

// 設定画面の1項目：左に項目名（と折りたたみの説明）、右に操作を1行で並べる。幅が狭ければ操作は次の行へ回る。
export function SettingRow({
  label,
  help,
  helpId,
  children,
}: {
  label: ReactNode
  help?: ReactNode
  helpId?: string
  children: ReactNode
}) {
  return (
    <div className="setting-row">
      <div className="setting-label">
        {label}
        {help && helpId && (
          <HelpNote id={helpId} label="説明">
            {help}
          </HelpNote>
        )}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  )
}

// 左右に選択肢の名前を添えたトグルスイッチ（オフ側・オン側）。
export function LabeledToggle({
  off,
  on,
  checked,
  onChange,
}: {
  off: ReactNode
  on: ReactNode
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="toggle-with-labels setting-toggle">
      {off}
      <span className="toggle-switch">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="toggle-slider" />
      </span>
      {on}
    </label>
  )
}
