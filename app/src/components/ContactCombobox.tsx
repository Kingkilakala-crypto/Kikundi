import { useMemo, useState } from 'react'
import { Check, ChevronsUpDown, Plus } from 'lucide-react'
import { useStore } from '../lib/store'
import type { Contact } from '../types'
import { Button } from './ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from './ui/command'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'
import { cn } from '@/lib/utils'

type ContactKind = Contact['kind']

/**
 * Searchable supplier/customer picker with inline "create new" —
 * same UX as QuickBooks' payee fields.
 */
export function ContactCombobox({
  kind,
  value,
  onChange,
  placeholder,
  extraNames = [],
  className,
}: {
  /** Which contact kind(s) to list. 'both' lists suppliers and customers. */
  kind: ContactKind | 'both'
  value: string
  onChange: (v: string) => void
  placeholder?: string
  /** Additional plain names (e.g. members, staff) shown as suggestions, not saved as contacts. */
  extraNames?: string[]
  className?: string
}) {
  const { db, addContact } = useStore()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')

  const contacts = useMemo(
    () =>
      db.contacts
        .filter((c) => kind === 'both' || c.kind === kind)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [db.contacts, kind],
  )

  const q = query.trim()
  const matches = contacts.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()))
  const extras = extraNames.filter(
    (n) =>
      n.toLowerCase().includes(q.toLowerCase()) &&
      !contacts.some((c) => c.name.toLowerCase() === n.toLowerCase()),
  )
  const exactExists =
    !!q &&
    (contacts.some((c) => c.name.toLowerCase() === q.toLowerCase()) ||
      extraNames.some((n) => n.toLowerCase() === q.toLowerCase()))

  const createNew = (name: string) => {
    const newKind: ContactKind = kind === 'both' ? 'customer' : kind
    addContact({ kind: newKind, name, phone: '', email: '', address: '' })
    onChange(name)
    setOpen(false)
    setQuery('')
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn('w-full justify-between font-normal', !value && 'text-muted-foreground', className)}
        >
          <span className="truncate">{value || placeholder || 'Select or type to search…'}</span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Search…" value={query} onValueChange={setQuery} />
          <CommandList>
            {matches.length === 0 && extras.length === 0 && !q && (
              <CommandEmpty>No records yet — type a name to create one.</CommandEmpty>
            )}
            <CommandGroup heading={kind === 'both' ? 'Suppliers & customers' : kind === 'supplier' ? 'Suppliers' : 'Customers'}>
              {matches.map((c) => (
                <CommandItem
                  key={c.id}
                  value={c.name}
                  onSelect={() => {
                    onChange(c.name)
                    setOpen(false)
                    setQuery('')
                  }}
                >
                  <Check className={cn('size-4', value === c.name ? 'opacity-100' : 'opacity-0')} />
                  <span className="truncate">{c.name}</span>
                  <span className="ml-auto text-xs text-muted-foreground">{c.kind}</span>
                </CommandItem>
              ))}
            </CommandGroup>
            {extras.length > 0 && (
              <CommandGroup heading="Others">
                {extras.map((n) => (
                  <CommandItem
                    key={n}
                    value={n}
                    onSelect={() => {
                      onChange(n)
                      setOpen(false)
                      setQuery('')
                    }}
                  >
                    <Check className={cn('size-4', value === n ? 'opacity-100' : 'opacity-0')} />
                    <span className="truncate">{n}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {q && !exactExists && (
              <CommandGroup>
                <CommandItem value={`__create__${q}`} onSelect={() => createNew(q)}>
                  <Plus className="size-4" />
                  Create “{q}”
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
