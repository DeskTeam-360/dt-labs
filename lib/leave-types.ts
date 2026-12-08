export const LEAVE_TYPES = [
  { value: 'annual', label: 'Annual Leave' },
  { value: 'block', label: 'Block Leave' },
  { value: 'sick', label: 'Sick Leave' },
  { value: 'special', label: 'Special Leave' },
] as const
export type LeaveType = (typeof LEAVE_TYPES)[number]['value']
export const isLeaveType = (v: unknown): v is LeaveType => LEAVE_TYPES.some((t) => t.value === v)
export const leaveLabel = (v: string) => LEAVE_TYPES.find((t) => t.value === v)?.label ?? 'Leave'
