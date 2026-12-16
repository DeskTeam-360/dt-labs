/** The two kinds of leave. A sick day is taken from Flexible. */
export const LEAVE_TYPES = [
  { value: 'flexible', label: 'Flexible Leave' },
  { value: 'annual', label: 'Annual Leave' },
] as const
export type LeaveType = (typeof LEAVE_TYPES)[number]['value']
export const isLeaveType = (v: unknown): v is LeaveType => LEAVE_TYPES.some((t) => t.value === v)

/** Kinds that existed before and may still be on older leave. */
const OLD_LABELS: Record<string, string> = { block: 'Block Leave', sick: 'Sick Leave', special: 'Special Leave' }
export const leaveLabel = (v: string) => LEAVE_TYPES.find((t) => t.value === v)?.label ?? OLD_LABELS[v] ?? 'Leave'
/** Which allowance a leave is taken from: everything that is not Annual comes out of Flexible. */
export const leaveBucket = (v: string): LeaveType => (v === 'annual' ? 'annual' : 'flexible')
