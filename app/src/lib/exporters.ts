import { toast } from 'sonner'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'

/** Download rows as an Excel-friendly CSV file. */
export function downloadCsv(filename: string, head: string[], rows: (string | number)[][]) {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`
  const lines = [head.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))]
  const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
  toast.success('Excel (CSV) file downloaded')
}

/** Download rows as a landscape PDF report. Section/total rows are rendered bold. */
export function downloadPdf(
  title: string,
  subtitle: string,
  filename: string,
  head: string[],
  rows: { cells: (string | number)[]; bold?: boolean; shaded?: boolean }[],
) {
  const doc = new jsPDF({ orientation: 'landscape' })
  doc.setFontSize(14)
  doc.text(title, 14, 14)
  doc.setFontSize(9)
  doc.text(`${subtitle} · Exported ${new Date().toLocaleString()}`, 14, 20)
  autoTable(doc, {
    head: [head],
    body: rows.map((r) => r.cells),
    startY: 24,
    styles: { fontSize: 8, cellPadding: 1.6 },
    headStyles: { fillColor: [15, 82, 65] },
    didParseCell: (data) => {
      const row = rows[data.row.index]
      if (data.section === 'body' && row) {
        if (row.bold) data.cell.styles.fontStyle = 'bold'
        if (row.shaded) data.cell.styles.fillColor = [232, 240, 237]
      }
    },
  })
  doc.save(filename)
  toast.success('PDF file downloaded')
}

export function dateSlug(): string {
  return new Date().toISOString().slice(0, 10)
}
