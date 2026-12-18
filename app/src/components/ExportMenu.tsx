import { Download } from 'lucide-react'
import { Button } from './ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'

/** Shared download icon with Excel/PDF options — used on every list page and view dialog. */
export function ExportMenu({
  onExcel,
  onPdf,
  onPrint,
}: {
  onExcel?: () => void
  onPdf?: () => void
  onPrint?: () => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" aria-label="Download" title="Download / Export">
          <Download className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {onExcel && <DropdownMenuItem onClick={onExcel}>Export to Excel (.csv)</DropdownMenuItem>}
        {onPdf && <DropdownMenuItem onClick={onPdf}>Export to PDF</DropdownMenuItem>}
        {onPrint && <DropdownMenuItem onClick={onPrint}>Print</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
