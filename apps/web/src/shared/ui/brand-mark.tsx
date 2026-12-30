import { cn } from '@/shared/lib/utils'

/**
 * The VetCare mascot app mark (Dr. Paws). One image everywhere - first-run
 * screen, sidebar, boot and read-only screens - so the brand mark always
 * matches the installed app icon.
 */
export const BrandMark = ({ className }: { className?: string }) => (
  <span className={cn('brand-mark', className)} aria-hidden>
    <img src="/favicon.svg" alt="" />
  </span>
)
