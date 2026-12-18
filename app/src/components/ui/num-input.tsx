import { useEffect, useState } from 'react'
import { Input } from './input'
import type { ComponentProps } from 'react'

type BaseProps = Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'type' | 'onFocus' | 'onBlur'>

/**
 * Number input that can be fully cleared — no forced "0".
 * Shows empty while the value is 0, selects all on focus, and reports 0 while empty.
 */
export function NumInput({
  value,
  onValue,
  onFocus,
  onBlur,
  ...props
}: BaseProps & {
  value: number
  onValue: (n: number) => void
  onFocus?: ComponentProps<typeof Input>['onFocus']
  onBlur?: ComponentProps<typeof Input>['onBlur']
}) {
  const [text, setText] = useState(value === 0 ? '' : String(value))
  const [focused, setFocused] = useState(false)

  useEffect(() => {
    if (!focused) setText(value === 0 ? '' : String(value))
  }, [value, focused])

  return (
    <Input
      type="number"
      value={text}
      onFocus={(e) => {
        setFocused(true)
        e.target.select()
        onFocus?.(e)
      }}
      onBlur={(e) => {
        setFocused(false)
        onBlur?.(e)
      }}
      onChange={(e) => {
        const t = e.target.value
        setText(t)
        onValue(t === '' ? 0 : Number(t))
      }}
      {...props}
    />
  )
}
