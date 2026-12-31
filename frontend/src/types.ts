export type Role = 'technician' | 'supervisor' | 'planner' | 'head' | 'manager' | 'admin';
export interface User { id: string; code: string; name: string; role: Role; specialty: string; active?: boolean; version?: number; }
export interface Asset { id: string; code: string; name: string; hall: string; line: string; manufacturer?: string; model?: string; serial?: string; criticality?: string; active?: boolean; version?: number; }
export interface Part { id: string; code: string; name: string; specification?: string; unit?: string; consumedQuantity: number | null; consumedReports?: number | null; unitCost?: number | null; version?: number; }
export interface LocationArea { name: string; scope: 'onsite' | 'offsite'; active: boolean; version: number; }
export interface Bootstrap { assets: Asset[]; people: (Pick<User, 'id' | 'code' | 'name' | 'specialty'> & Partial<Pick<User, 'active' | 'role'>>)[]; parts: Part[]; locations: string[]; locationAreas?: LocationArea[]; specialties: string[]; catalogPaging?: boolean; catalogCounts?: { assets: number; parts: number; people: number }; assetLines?: { hall: string; line: string }[]; }
export interface PageResult<T> { items: T[]; page: number; pageSize: number; total: number; totalPages: number; }
export interface Participant { personId: string; personName?: string; specialty?: string; minutes: number; gradingPolicy?: 'two-stage-v1' | 'head-only-v1'; headGradeMaximum?: 3 | 9; supervisorCoefficient?: number | null; supervisorScoreSource?: 'individual' | 'legacy-specialty' | null; headCoefficient?: number | null; headScoreSource?: 'individual' | 'legacy-order' | null; finalScore?: number | null; }
export interface ParticipantScore { personId: string; specialty: string; coefficient: number; actorName: string; createdAt: string; source: 'individual' | 'legacy-specialty'; }
export interface ParticipantHeadScore { personId: string; specialty: string; coefficient: number; actorName: string; createdAt: string; source: 'individual' | 'legacy-order'; }
export interface OrderPart { partId: string; code?: string; name?: string; unit?: string; quantity: number; }
export interface ChecklistItem { text: string; done: boolean; }
export interface Approval { id: string; stage: string; specialty?: string; decision: string; coefficient?: number | null; reason?: string; actorName: string; createdAt: string; carriedFromApprovalId?: string; carriedFromRevision?: number; carriedByName?: string; carriedAt?: string; }
export interface WorkOrder {
 workTarget?: 'location' | 'equipment';
 reportedDowntimeMinutes?:number|null;
 pmEffectiveSupervisorId?:string; pmOriginalSupervisorId?:string; pmCanTransferResponsibility?:boolean; pmExecutionSpecialty?:string;
 pmCanDelegateApproval?:boolean; pmApprovalReviewerId?:string|null;
 pmOverdue?:boolean; pmAssigned?:boolean; pmOverdueDays?:number; pmLateExecution?:boolean; pmSubmittedAt?:string|null; pmExecutedAt?:string|null;
 pmAssetCodes?:string[]; pmWeeklyPlanId?:string; pmSpecialty?:string; pmSupervisorId?:string; pmSheet?:import('./PmLibrary').PmTemplate; pmResults?:Record<string,string>; pmExecutionState?:string; pmWindow?:{year:number;month:number;week:number;startDate:string;endDate:string;startUtc:string;endUtc:string};
 id: string; number: string; version: number; planId?: string; type: string; status: string; assetId: string; assetCode: string; assetName: string; hall: string; line: string; title: string; description: string; workDate: string; startTime: string; endTime: string; durationMinutes: number; dueDate?: string | null; createdBy: string; createdByName: string; assigneeId?: string | null; assigneeName?:string|null; participants: Participant[]; parts: OrderPart[]; noteType?: string | null; note?: string | null; component?: string | null; downtimeMinutes: number; productionStopped: boolean; checklist?: ChecklistItem[]; score?: number; createdAt: string; updatedAt: string; approvals?: Approval[]; history?: Record<string, unknown>[];
 historyTotal?: number; historyPage?: number; historyPageSize?: number; historyHasMore?: boolean;
 canDecide?: boolean; canReviewCorrect?: boolean; canEdit?: boolean; canSubmit?: boolean; canCancel?: boolean; decisionStage?: string | null; decisionSpecialty?: string | null; pendingSupervisorSpecialties?: string[]; participantScores?: ParticipantScore[]; participantHeadScores?: ParticipantHeadScore[]; headCoefficient?: number | null;
}
export interface Inbox { orders: WorkOrder[]; counts: { total: number; pm: number; em: number; cm?: number; general?: number; project: number; overdue: number }; stage: string | null; specialty: string | null; }
export interface OrderPage { orders: WorkOrder[]; total: number; page: number; pageSize: number; totalPages: number; counts?: { total: number; assigned: number; returned: number; assignedPending: number }; }
export interface InboxPage extends Inbox { total: number; page: number; pageSize: number; totalPages: number; }
export interface Plan { issue?: string; description?: string; id: string; version: number; assetId: string; assetName?: string; title: string; intervalDays: number; nextDueDate: string; assigneeId?: string | null; assigneeName?: string; checklist: ChecklistItem[]; active: boolean; }
export interface Consumption { id: string; partCode: string; partName: string; unit?: string; quantity: number; orderId: string; orderNumber: string; executedAt: string; approvedAt: string; actorName: string; }
export interface Dashboard { total: number; open: number; completed: number; overdue: number; repairMinutes: number; personMinutes: number; score: number; byType: { name: string; count: number }[]; byStatus: { name: string; count: number }[]; byAsset: { code: string; name: string; minutes: number; count: number }[]; repair?: { id: string; code: string; name: string; minutes: number }[]; recent: WorkOrder[]; }
export interface Settings {
 packageRevision?: number;
 pmScheduler?: import('./operationalStatus').SchedulerState | null;
 oeeState?: import('./operationalStatus').OeeState;
 companyName: string; databaseMode: string; version: string; timezone: string; backupPolicy: string; automaticBackup?: { enabled: boolean; intervalHours: number; retentionCount: number | null; directory: string; running: boolean; lastCompletedAt: string | null; nextDueAt: string | null; lastError: string | null; method: string }; }
