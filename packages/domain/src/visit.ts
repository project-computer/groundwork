import { z } from 'zod'

export const VISIT_SECTIONS = [
  'cc',
  'hx',
  'pe',
  'assessment',
  'tx',
  'rx',
  'plan',
] as const

export type VisitSection = (typeof VISIT_SECTIONS)[number]

export const VISIT_SECTION_LABELS: Record<VisitSection, string> = {
  cc: 'Chief complaint',
  hx: 'History',
  pe: 'Physical exam',
  assessment: 'Assessment',
  tx: 'Treatments',
  rx: 'Prescriptions',
  plan: 'Plan',
}

export type VisitStatus = 'draft' | 'finalized'

export const isVisitEditable = (status: VisitStatus): boolean =>
  status === 'draft'

export const visitSectionDraftSchema = z.object({
  cc: z.string(),
  hx: z.string(),
  peNotes: z.string(),
  assessment: z.string(),
  plan: z.string(),
})

export type VisitSectionDraft = z.infer<typeof visitSectionDraftSchema>

export const prescriptionSchema = z.object({
  medication: z.string().min(1),
  dose: z.string().min(1),
  route: z.string().min(1),
  frequency: z.string().min(1),
  duration: z.string().min(1),
  quantity: z.string().min(1),
  instructions: z.string(),
})

export type PrescriptionInput = z.infer<typeof prescriptionSchema>
