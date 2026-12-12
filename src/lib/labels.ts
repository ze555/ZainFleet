export const SETTLEMENT_STATUS: Record<string, [string, string]> = { draft: ['مسودة', 'slate'], approved: ['معتمدة', 'sky'], paid: ['مدفوعة', 'emerald'] };
export const HANDOVER_STATUS: Record<string, [string, string]> = { pending: ['بانتظار التأكيد', 'amber'], confirmed: ['مؤكد', 'emerald'], rejected: ['مرفوض', 'rose'] };
export const TICKET_TONE: Record<string, string> = { open: 'rose', in_progress: 'amber', resolved: 'emerald', closed: 'slate' };
export const TICKET_PRIORITY: Record<string, [string, string]> = { low: ['منخفضة', 'slate'], normal: ['عادية', 'sky'], high: ['عالية', 'rose'] };
export const TICKET_SOURCE: Record<string, string> = { staff: 'الموظفين', merchant: 'بوابة العميل', tracking_page: 'صفحة التتبع', portal: 'بوابة العميل', rating: 'تقييم منخفض' };
