/**
 * Drizzle schema — PostgreSQL tables used by the app.
 */
import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core'

const ts = (name: string) => timestamp(name, { withTimezone: true })

// ============ Users ============
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  passwordHash: text('password_hash'),
  firstName: varchar('first_name', { length: 255 }),
  lastName: varchar('last_name', { length: 255 }),
  fullName: varchar('full_name', { length: 255 }),
  avatarUrl: text('avatar_url'),
  role: varchar('role', { length: 50 }).notNull().default('user'),
  permissions: jsonb('permissions'),
  status: varchar('status', { length: 50 }).notNull().default('active'),
  isEmailVerified: boolean('is_email_verified').default(false),
  lastLoginAt: ts('last_login_at'),
  lastActiveAt: ts('last_active_at'),
  phone: varchar('phone', { length: 20 }),
  department: varchar('department', { length: 100 }),
  position: varchar('position', { length: 100 }),
  bio: text('bio'),
  timezone: varchar('timezone', { length: 50 }).default('UTC'),
  locale: varchar('locale', { length: 10 }).default('en'),
  /** job_types.slug preselected in the ticket Time Tracker. */
  defaultJobType: varchar('default_job_type', { length: 64 }),
  mustChangePassword: boolean('must_change_password').default(false),
  /** First / last working day (WIB calendar date). Used for team capacity. */
  joinedAt: date('joined_at'),
  leftAt: date('left_at'),
  /** The shift this person is on right now (catalog: shifts). */
  shiftId: uuid('shift_id'),
  metadata: jsonb('metadata'),
  companyId: uuid('company_id'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
})

// ============ Companies ============
export const companies = pgTable('companies', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 255 }).notNull(),
  isActive: boolean('is_active').default(true),
  email: varchar('email', { length: 255 }),
  /** Domain list: emails with these domains belong to this company. E.g. ['acme.com','acme.co.id'] */
  domainList: text('domain_list').array().default([]),
  color: varchar('color', { length: 20 }).default('#000000'),
  activeTeamId: uuid('active_team_id'),
  activeManagerId: uuid('active_manager_id'),
  activeTime: numeric('active_time', { precision: 7, scale: 2, mode: 'number' }).notNull().default(0),
  /** Manual position of the customer in Round Robin and reports (1 = first). Null = after all numbered ones. */
  displayOrder: integer('display_order'),
  isCustomer: boolean('is_customer').notNull().default(false),
  freshdeskId: bigint('freshdesk_id', { mode: 'number' }),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

/** Company Log: end-of-day snapshot of companies.active_*; one row per company per UTC calendar day (cron + manual). */
export const companyDailyActiveAssignments = pgTable(
  'company_daily_active_assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    snapshotDate: date('snapshot_date').notNull(),
    activeTeamId: uuid('active_team_id'),
    activeManagerId: uuid('active_manager_id'),
    activeTime: numeric('active_time', { precision: 7, scale: 2, mode: 'number' }).notNull().default(0),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('company_daily_active_assignments_company_id_snapshot_date_key').on(
      t.companyId,
      t.snapshotDate
    ),
    index('company_daily_active_assignments_snapshot_date_idx').on(t.snapshotDate),
  ]
)

/** member | company_admin — company_admin can add portal users & reset their passwords */
export const companyUsers = pgTable(
  'company_users',
  {
    companyId: uuid('company_id').notNull(),
    userId: uuid('user_id').notNull(),
    companyRole: varchar('company_role', { length: 32 }).notNull().default('member'),
    ticketAccess: boolean('ticket_access').notNull().default(false),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.companyId, t.userId] })]
)

export const companyDataTemplates = pgTable('company_data_templates', {
  id: varchar('id', { length: 255 }).primaryKey(),
  title: varchar('title', { length: 255 }).notNull(),
  group: varchar('group', { length: 100 }),
  isActive: boolean('is_active').default(true),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

export const companyDatas = pgTable(
  'company_datas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id').notNull(),
    dataTemplateId: varchar('data_template_id', { length: 255 }).notNull(),
    value: text('value'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [unique('company_datas_company_id_data_template_id_key').on(t.companyId, t.dataTemplateId)]
)

// ============ Teams ============
export const teams = pgTable('teams', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 255 }).notNull(),
  type: varchar('type', { length: 100 }),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
})

export const teamMembers = pgTable(
  'team_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    teamId: uuid('team_id').notNull(),
    userId: uuid('user_id').notNull(),
    role: varchar('role', { length: 50 }).default('member'),
    joinedAt: ts('joined_at').notNull().defaultNow(),
  },
  (t) => [unique('team_members_team_id_user_id_key').on(t.teamId, t.userId)]
)

// ============ Projects (id, title, description — activity = project_* tickets in tickets table) ============
export const projects = pgTable('projects', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: varchar('title', { length: 255 }).notNull(),
  description: text('description'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

export const projectStatuses = pgTable(
  'project_statuses',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 100 }).notNull(),
    slug: varchar('slug', { length: 50 }).notNull(),
    color: varchar('color', { length: 20 }).notNull().default('#d9d9d9'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [unique('project_statuses_project_id_slug_key').on(t.projectId, t.slug)]
)

// ============ Ticket Types, Priorities, Tags ============
export const ticketTypes = pgTable('ticket_types', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  slug: varchar('slug', { length: 50 }).notNull().unique(),
  title: varchar('title', { length: 100 }).notNull(),
  /** Shown on the Reference page and in glossary-style help. */
  description: text('description').default(''),
  color: varchar('color', { length: 20 }).default('#000000'),
  sortOrder: integer('sort_order').default(0),
  /** Hidden from customer ticket forms and `/api/ticket-types` list when true. */
  isAgentOnly: boolean('is_agent_only').notNull().default(false),
  companyId: uuid('company_id'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

export const ticketPriorities = pgTable('ticket_priorities', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  slug: varchar('slug', { length: 50 }).notNull().unique(),
  title: varchar('title', { length: 100 }).notNull(),
  /** Shown on the Reference page and in glossary-style help. */
  description: text('description').default(''),
  color: varchar('color', { length: 20 }).default('#000000'),
  sortOrder: integer('sort_order').default(0),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

export const tags = pgTable('tags', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 100 }).notNull(),
  slug: varchar('slug', { length: 100 }).notNull().unique(),
  color: varchar('color', { length: 20 }).default('#000000'),
  companyId: uuid('company_id'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

export const ticketStatuses = pgTable('ticket_statuses', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  slug: varchar('slug', { length: 50 }).notNull().unique(),
  title: varchar('title', { length: 100 }).notNull(),
  description: text('description').default(''),
  customerTitle: varchar('customer_title', { length: 255 }),
  color: varchar('color', { length: 20 }).notNull(),
  showInKanban: boolean('show_in_kanban').default(true),
  /** When false, API and UI must not allow deleting this row (seeded / system statuses). */
  isDeletable: boolean('is_deletable').notNull().default(true),
  /** When false, hidden from status pickers and default kanban; existing tickets keep slug. */
  isActive: boolean('is_active').notNull().default(true),
  sortOrder: integer('sort_order').default(0),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

// ============ Tickets ============
export const tickets = pgTable('tickets', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  title: varchar('title', { length: 255 }).notNull(),
  description: text('description'),
  /** Immutable copy of description before first edit — set once, never overwritten. */
  originalDescription: text('original_description'),
  shortNote: text('short_note'),
  createdBy: uuid('created_by'),
  /** Customer-facing email reply recipient when set; otherwise use createdBy. */
  contactUserId: uuid('contact_user_id'),
  dueDate: ts('due_date'),
  status: varchar('status', { length: 50 }).notNull().default('open'),
  visibility: varchar('visibility', { length: 50 }).notNull().default('private'),
  teamId: uuid('team_id'),
  gmailThreadId: varchar('gmail_thread_id', { length: 255 }),
  /** Numeric Priority level (not an FK to ticket_priorities). NULL when closed support (out of queue). */
  priority: integer('priority').default(0),
  createdVia: varchar('created_via', { length: 50 }),
  /** Set on a secondary ticket after a merge: the primary ticket it is "Part of". */
  mergedIntoTicketId: integer('merged_into_ticket_id'),
  lastReadAt: ts('last_read_at'),
  /** When a customer last opened the ticket (unread-dot for customers). */
  customerLastReadAt: ts('customer_last_read_at'),
  /** When an agent/staff last opened the ticket (unread-dot for staff). */
  staffLastReadAt: ts('staff_last_read_at'),
  typeId: integer('type_id').references(() => ticketTypes.id, { onDelete: 'restrict' }),
  /** support | spam | trash | project — `project` = board card under a project; hidden from main ticket lists */
  ticketType: varchar('ticket_type', { length: 32 }).notNull().default('support'),
  companyId: uuid('company_id'),
  /** When set with ticket_type = project, groups this ticket under a project board. */
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  projectStatusId: integer('project_status_id').references(() => projectStatuses.id, {
    onDelete: 'set null',
  }),
  /** Origin of the ticket: 'freshdesk' for imported tickets, null for natively created ones. */
  source: varchar('source', { length: 32 }),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

export const ticketAssignees = pgTable(
  'ticket_assignees',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ticketId: integer('ticket_id').notNull(),
    userId: uuid('user_id').notNull(),
    createdAt: ts('created_at').defaultNow(),
    updatedAt: ts('updated_at').defaultNow(),
  },
  (t) => [unique('ticket_assignees_ticket_id_user_id_key').on(t.ticketId, t.userId)]
)

export const ticketChecklist = pgTable('ticket_checklist', {
  id: uuid('id').primaryKey().defaultRandom(),
  ticketId: integer('ticket_id').notNull(),
  title: text('title').notNull(),
  isCompleted: boolean('is_completed').default(false),
  orderIndex: integer('order_index').default(0),
  completedAt: ts('completed_at'),
  completedByUserId: uuid('completed_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  completionNote: text('completion_note'),
  groupName: text('group_name'),
  createdAt: ts('created_at').notNull().defaultNow(),
})

export const checklistTemplates = pgTable('checklist_templates', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: text('title').notNull(),
  description: text('description'),
  createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

export const checklistTemplateGroups = pgTable('checklist_template_groups', {
  id: uuid('id').primaryKey().defaultRandom(),
  templateId: uuid('template_id')
    .notNull()
    .references(() => checklistTemplates.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  orderIndex: integer('order_index').default(0),
})

export const checklistTemplateItems = pgTable('checklist_template_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  templateId: uuid('template_id')
    .notNull()
    .references(() => checklistTemplates.id, { onDelete: 'cascade' }),
  groupId: uuid('group_id').references(() => checklistTemplateGroups.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  note: text('note'),
  orderIndex: integer('order_index').default(0),
})

export const ticketComments = pgTable('ticket_comments', {
  id: uuid('id').primaryKey().defaultRandom(),
  ticketId: integer('ticket_id').notNull(),
  userId: uuid('user_id').notNull(),
  comment: text('comment').notNull(),
  visibility: text('visibility').default('note'),
  authorType: text('author_type').default('agent'),
  /** For notes: user IDs tagged (non-customer users to notify) */
  taggedUserIds: uuid('tagged_user_ids').array(),
  /** For replies: CC and BCC emails when sending via email integration */
  ccEmails: text('cc_emails').array(),
  bccEmails: text('bcc_emails').array(),
  createdAt: ts('created_at').notNull().defaultNow(),
  /** Wall-clock time when the row was actually inserted into the DB. Never back-dated (unlike createdAt for email imports). Used for unread-dot logic. */
  receivedAt: ts('received_at').notNull().defaultNow(),
  /** Freshdesk conversation ID — used to dedup on re-import/resync. Null for comments created natively. */
  fdConversationId: bigint('fd_conversation_id', { mode: 'number' }).unique(),
  /** Last editor (agent who edited the comment, may differ from original author). */
  editedByUserId: uuid('edited_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  /** When the comment was last edited. */
  editedAt: ts('edited_at'),
  /** Set when this reply was split into its own ticket (the reply stays, marked "Split to #N"). */
  splitToTicketId: integer('split_to_ticket_id'),
  /** 'api' when written through the API; null for comments made in the app. */
  source: varchar('source', { length: 16 }),
  /** For API comments: the assistant that wrote it (Claude, ChatGPT, ...), as it named itself. */
  sourceLabel: varchar('source_label', { length: 60 }),
})

/** One saved AI summary per anchor (per comment, description, or ticket header). */
export const ticketAiSummaries = pgTable(
  'ticket_ai_summaries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ticketId: integer('ticket_id')
      .notNull()
      .references(() => tickets.id, { onDelete: 'cascade' }),
    anchorType: varchar('anchor_type', { length: 32 }).notNull(),
    focalCommentId: uuid('focal_comment_id').references(() => ticketComments.id, {
      onDelete: 'cascade',
    }),
    summary: jsonb('summary').notNull().default([]),
    checklist: jsonb('checklist').notNull().default([]),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
    appliedToCommentAt: ts('applied_to_comment_at'),
    appliedToDescriptionAt: ts('applied_to_description_at'),
    appliedToChecklistAt: ts('applied_to_checklist_at'),
  },
  (t) => [
    uniqueIndex('ticket_ai_summaries_anchor_unique').on(
      t.ticketId,
      t.anchorType,
      t.focalCommentId
    ),
  ]
)

/** Append-only audit trail for ticket lifecycle (create/update/delete, comments, automation, email). */
export const ticketActivityLog = pgTable(
  'ticket_activity_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** SET NULL when ticket row is deleted so history rows remain. */
    ticketId: integer('ticket_id').references(() => tickets.id, { onDelete: 'set null' }),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorRole: varchar('actor_role', { length: 32 }).notNull().default('agent'),
    action: varchar('action', { length: 64 }).notNull(),
    metadata: jsonb('metadata'),
    relatedCommentId: uuid('related_comment_id').references(() => ticketComments.id, {
      onDelete: 'set null',
    }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('ticket_activity_log_ticket_id_created_at_idx').on(t.ticketId, t.createdAt)]
)

/** Append-only audit: users, auth, settings catalog edits (tags, statuses, types, etc.). */
export const systemActivityLog = pgTable(
  'system_activity_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorRole: varchar('actor_role', { length: 32 }).notNull().default('agent'),
    category: varchar('category', { length: 32 }).notNull(),
    action: varchar('action', { length: 64 }).notNull(),
    entityType: varchar('entity_type', { length: 64 }),
    entityId: varchar('entity_id', { length: 255 }),
    metadata: jsonb('metadata'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('system_activity_log_category_created_at_idx').on(t.category, t.createdAt),
    index('system_activity_log_entity_created_at_idx').on(t.entityType, t.entityId, t.createdAt),
  ]
)

export const ticketAttributs = pgTable(
  'ticket_attributs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ticketId: integer('ticket_id').notNull(),
    metaKey: varchar('meta_key', { length: 255 }).notNull(),
    metaValue: text('meta_value'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [unique('ticket_attributs_ticket_id_meta_key_key').on(t.ticketId, t.metaKey)]
)

export const companyAttributes = pgTable(
  'company_attributes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id').notNull(),
    metaKey: varchar('meta_key', { length: 255 }).notNull(),
    metaValue: text('meta_value'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [unique('company_attributes_company_id_meta_key_key').on(t.companyId, t.metaKey)]
)

/** timer = start/stop clock; manual = user-entered duration (always completed rows) */
export const ticketTimeTrackerTypes = ['timer', 'manual'] as const
export type TicketTimeTrackerType = (typeof ticketTimeTrackerTypes)[number]

/** Work category for time sessions; slug stored on tracker (no join for list rows). */
export const jobTypes = pgTable('job_types', {
  slug: varchar('slug', { length: 64 }).primaryKey(),
  title: varchar('title', { length: 255 }).notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: ts('created_at').notNull().defaultNow(),
})

export const ticketTimeTracker = pgTable('ticket_time_tracker', {
  id: uuid('id').primaryKey().defaultRandom(),
  ticketId: integer('ticket_id').notNull(),
  userId: uuid('user_id').notNull(),
  /** timer | manual — enables parallel timer sessions across tickets; manual rows are closed entries */
  trackerType: varchar('tracker_type', { length: 32 }).notNull().default('timer'),
  /** job_types.slug — what this session was for (string; title resolved in API via catalog map). */
  jobType: varchar('job_type', { length: 64 }).references(() => jobTypes.slug, { onDelete: 'set null' }),
  startTime: ts('start_time').notNull(),
  stopTime: ts('stop_time'),
  durationSeconds: integer('duration_seconds'),
  /** Reporting/billable seconds; defaults to duration_seconds; admin/manager may override. */
  durationAdjustment: integer('duration_adjustment'),
  /** Optional note; editable after session is completed. */
  note: text('note'),
  createdAt: ts('created_at').notNull().defaultNow(),
})

export const ticketTags = pgTable(
  'ticket_tags',
  {
    ticketId: integer('ticket_id').notNull().references(() => tickets.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id').notNull().references(() => tags.id, { onDelete: 'restrict' }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.ticketId, t.tagId] })]
)

export const ticketAttachments = pgTable('ticket_attachments', {
  id: uuid('id').primaryKey().defaultRandom(),
  ticketId: integer('ticket_id').notNull(),
  fileUrl: text('file_url').notNull(),
  fileName: text('file_name').notNull(),
  filePath: text('file_path').notNull(),
  uploadedBy: uuid('uploaded_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
})

/** All emails ever CC'd on this ticket - used to auto-CC on future replies */
export const ticketCcRecipients = pgTable(
  'ticket_cc_recipients',
  {
    ticketId: integer('ticket_id').notNull(),
    email: varchar('email', { length: 255 }).notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [unique('ticket_cc_recipients_ticket_email').on(t.ticketId, t.email)]
)

export const commentAttachments = pgTable('comment_attachments', {
  id: uuid('id').primaryKey().defaultRandom(),
  commentId: uuid('comment_id').notNull(),
  fileUrl: text('file_url').notNull(),
  fileName: text('file_name').notNull(),
  filePath: text('file_path').notNull(),
  uploadedBy: uuid('uploaded_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
})

// ============ Screenshots ============
export const screenshots = pgTable('screenshots', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  fileName: varchar('file_name', { length: 255 }).notNull(),
  filePath: text('file_path').notNull(),
  fileUrl: text('file_url').notNull(),
  fileSize: bigint('file_size', { mode: 'number' }),
  mimeType: varchar('mime_type', { length: 100 }),
  ticketId: integer('ticket_id'),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  title: varchar('title', { length: 255 }),
  description: text('description'),
  tags: text('tags').array(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

// ============ Website Crawl ============
export const companyWebsites = pgTable('company_websites', {
  id: uuid('id').primaryKey().defaultRandom(),
  companyId: uuid('company_id').notNull(),
  url: text('url').notNull(),
  title: varchar('title', { length: 255 }),
  description: text('description'),
  isPrimary: boolean('is_primary').default(false),
  /** Up to three page paths always shown in the maintenance sample instead of random pages (migration 109). */
  samplePaths: text('sample_paths').array().notNull().default([]),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

export const crawlSessions = pgTable('crawl_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  companyWebsiteId: uuid('company_website_id').notNull(),
  status: varchar('status', { length: 50 }).default('pending'),
  totalPages: integer('total_pages').default(0),
  crawledPages: integer('crawled_pages').default(0),
  failedPages: integer('failed_pages').default(0),
  uncrawledPages: integer('uncrawled_pages').default(0),
  brokenPages: integer('broken_pages').default(0),
  errorMessage: text('error_message'),
  maxDepth: integer('max_depth').default(3),
  maxPages: integer('max_pages').default(100),
  /** Who started it (the pictures taken after the crawl are saved under their name). */
  startedBy: uuid('started_by'),
  screenshotHomepage: boolean('screenshot_homepage').notNull().default(false),
  screenshotRandomCount: integer('screenshot_random_count').notNull().default(0),
  /** What the WordPress site reported when this crawl was checked (Check now); see migration 103. */
  wpSnapshot: jsonb('wp_snapshot').$type<Record<string, unknown> | null>(),
  wpSnapshotAt: ts('wp_snapshot_at'),
  /** Images of the crawled pages that did not load; images_checked is null for a crawl made before images were looked at (migration 108). */
  brokenImages: jsonb('broken_images').$type<{ url: string; status: number | null; error: string | null; pages: string[] }[] | null>(),
  imagesChecked: integer('images_checked'),
  startedAt: ts('started_at'),
  completedAt: ts('completed_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

export const crawlPages = pgTable('crawl_pages', {
  id: uuid('id').primaryKey().defaultRandom(),
  crawlSessionId: uuid('crawl_session_id').notNull(),
  url: text('url').notNull(),
  title: varchar('title', { length: 255 }),
  description: text('description'),
  depth: integer('depth').default(0),
  status: varchar('status', { length: 50 }).default('pending'),
  httpStatusCode: integer('http_status_code'),
  errorMessage: text('error_message'),
  contentType: varchar('content_type', { length: 255 }),
  headingHierarchy: jsonb('heading_hierarchy'),
  metaTags: jsonb('meta_tags'),
  links: jsonb('links'),
  externalLinks: jsonb('external_links').$type<Array<{ url: string; text: string; tag: string }>>(),
  crawledAt: ts('crawled_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

export const companyKnowledgeBases = pgTable('company_knowledge_bases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id'),
    type: text('type'),
    content: text('content'),
    sourceIds: text('source_ids').array(),
    contentTemplateId: uuid('content_template_id'),
    usedFields: text('used_fields').array(),
    embedding: jsonb('embedding'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [unique('company_knowledge_bases_company_template_key').on(t.companyId, t.contentTemplateId)]
)

// ============ Knowledge Base Articles (edukasi customer) ============
export const knowledgeBaseArticles = pgTable('knowledge_base_articles', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: varchar('title', { length: 500 }).notNull(),
  status: varchar('status', { length: 50 }).notNull().default('draft'),
  description: text('description'),
  category: varchar('category', { length: 100 }).default('general'),
  sortOrder: integer('sort_order').default(0),
  /** If null or empty, published article is visible to every role. Otherwise only these roles. */
  targetRoles: text('target_roles').array(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

export const aiTokenUsage = pgTable('ai_token_usage', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id'),
  usedFor: varchar('used_for', { length: 100 }).notNull(),
  aiModel: varchar('ai_model', { length: 100 }).notNull(),
  aiVersion: varchar('ai_version', { length: 50 }),
  generatedDate: ts('generated_date').notNull().defaultNow(),
  contentText: text('content_text'),
  promptId: uuid('prompt_id'),
  vectorReferenceId: uuid('vector_reference_id'),
  promptTokens: integer('prompt_tokens').default(0),
  completionTokens: integer('completion_tokens').default(0),
  totalTokens: integer('total_tokens').default(0),
  companyId: uuid('company_id'),
  createdAt: ts('created_at').notNull().defaultNow(),
})

// ============ Email ============
export const emailIntegrations = pgTable('email_integrations', {
  id: uuid('id').primaryKey().defaultRandom(),
  provider: varchar('provider', { length: 50 }).notNull().unique().default('google'),
  emailAddress: varchar('email_address', { length: 255 }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  expiresAt: ts('expires_at'),
  isActive: boolean('is_active').default(true),
  lastSyncAt: ts('last_sync_at'),
  createdBy: uuid('created_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

export const emailMessages = pgTable('email_messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  gmailMessageId: varchar('gmail_message_id', { length: 255 }).notNull().unique(),
  threadId: varchar('thread_id', { length: 255 }),
  fromEmail: varchar('from_email', { length: 255 }),
  toEmail: varchar('to_email', { length: 255 }),
  subject: text('subject'),
  snippet: text('snippet'),
  ticketId: integer('ticket_id'),
  direction: varchar('direction', { length: 20 }).notNull(),
  rfcMessageId: varchar('rfc_message_id', { length: 512 }),
  syncedAt: ts('synced_at').notNull().defaultNow(),
  createdAt: ts('created_at').notNull().defaultNow(),
})

export const emailSkipList = pgTable('email_skip_list', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  reason: text('reason'),
  createdAt: ts('created_at').notNull().defaultNow(),
})

/** Incoming Webhook per rule → one Slack channel; filter JSON matches ticket dimensions & events */
export const slackTicketNotificationRules = pgTable('slack_ticket_notification_rules', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 255 }),
  webhookUrl: text('webhook_url').notNull(),
  isEnabled: boolean('is_enabled').notNull().default(true),
  filter: jsonb('filter').notNull().default({}),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

// ============ Automation Rules ============
export const automationRules = pgTable('automation_rules', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  name: varchar('name', { length: 255 }),
  eventType: varchar('event_type', { length: 50 }).notNull().default('ticket_created'),
  conditions: jsonb('conditions').notNull().default({}),
  actions: jsonb('actions').notNull().default({}),
  priority: integer('priority').notNull().default(0),
  companyId: uuid('company_id'),
  status: boolean('status').notNull().default(true),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

// ============ API Tokens ============
/** Email / notification / reply templates (seeded; admin edits content & active flag only). */
export const messageTemplates = pgTable(
  'message_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    type: varchar('type', { length: 64 }).notNull(),
    templateGroup: varchar('template_group', { length: 128 }).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    key: varchar('key', { length: 128 }).notNull().unique(),
    status: varchar('status', { length: 32 }).notNull().default('active'),
    emailSubject: text('email_subject'),
    content: text('content'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('message_templates_template_group_idx').on(t.templateGroup),
    index('message_templates_type_idx').on(t.type),
  ]
)

export const apiTokens = pgTable('api_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  token: varchar('token', { length: 255 }).notNull().unique(),
  name: varchar('name', { length: 255 }).default('Chrome Extension'),
  lastUsedAt: ts('last_used_at'),
  expiresAt: ts('expires_at'),
  isActive: boolean('is_active').default(true),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

/** Singleton row: global running-text announcement (see GLOBAL_ANNOUNCEMENT_ROW_ID). */
export const globalAnnouncement = pgTable('global_announcement', {
  id: uuid('id').primaryKey(),
  message: text('message').notNull().default(''),
  isEnabled: boolean('is_enabled').notNull().default(false),
  startsAt: ts('starts_at'),
  endsAt: ts('ends_at'),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})

/** Named filter presets for Customer time report (global for managers/admins); multiple rows after migration 023. */
export const customerTimeReportDefaults = pgTable('customer_time_report_defaults', {
  id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
  /** Label shown in the Saved filters control and when saving. */
  title: varchar('title', { length: 200 }).notNull().default('Saved filter'),
  filters: jsonb('filters').notNull(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})

/** Customer time report — saved recap (full month, full ISO week, or custom range). */
export const recapSnapshots = pgTable(
  'recap_snapshots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: varchar('title', { length: 500 }).notNull(),
    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),
    periodType: varchar('period_type', { length: 16 }).notNull(),
    teamIds: jsonb('team_ids').notNull().$type<string[]>(),
    teamKey: varchar('team_key', { length: 2000 }).notNull(),
    payload: jsonb('payload').notNull(),
    createdBy: uuid('created_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('recap_snapshots_upsert_idx').on(t.teamKey, t.periodStart, t.periodEnd, t.title),
    index('recap_snapshots_period_idx').on(t.periodStart, t.periodEnd),
  ]
)

/** Customer weekly recap: one row per team × company × ISO week (materialized; gray weeks = not embedded). */
export const customerWeeklyRecapCells = pgTable(
  'customer_weekly_recap_cells',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    weekStart: date('week_start').notNull(),
    weekEnd: date('week_end').notNull(),
    isoYear: integer('iso_year').notNull(),
    isoWeek: integer('iso_week').notNull(),
    isEmbedded: boolean('is_embedded').notNull().default(false),
    /** Sum of `active_time` (hours) from company_daily rows where active_team_id = team_id for that week. */
    clientTimeHours: integer('client_time_hours').notNull().default(0),
    trackerReportedSeconds: bigint('tracker_reported_seconds', { mode: 'number' }).notNull().default(0),
    computedAt: ts('computed_at').notNull().defaultNow(),
  },
  (t) => [
    unique('customer_weekly_recap_cells_team_company_week_uid').on(t.teamId, t.companyId, t.weekStart),
    index('customer_weekly_recap_cells_team_week_idx').on(t.teamId, t.weekStart),
    index('customer_weekly_recap_cells_company_idx').on(t.companyId),
  ]
)

// ============ AI Settings ============
/** Multi-row AI provider presets; only the row with isActive=true is used at runtime. */
export const aiSettings = pgTable('ai_settings', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 128 }).notNull().default('Default'),
  isActive: boolean('is_active').notNull().default(false),
  provider: varchar('provider', { length: 32 }).notNull().default('openai'),
  openaiApiKey: text('openai_api_key'),
  openaiBaseUrl: text('openai_base_url'),
  openaiModel: varchar('openai_model', { length: 128 }),
  codexApiKey: text('codex_api_key'),
  codexBaseUrl: text('codex_base_url'),
  codexModel: varchar('codex_model', { length: 128 }),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})

// ============ Recurring Tickets ============
/**
 * Template + schedule for auto-creating tickets on a recurring basis.
 * frequency: 'daily' | 'weekdays' | 'weekends' | 'specific_days' | 'specific_date' | 'interval'
 * - specific_days: uses specificDays int[] (0=Sun … 6=Sat)
 * - specific_date: uses specificDate int[] (1–31, days of month)
 * - interval: uses intervalDays int (every N days)
 */
export const recurringTickets = pgTable('recurring_tickets', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: varchar('title', { length: 255 }).notNull(),
  description: text('description'),
  frequency: varchar('frequency', { length: 32 }).notNull().default('daily'),
  specificDays: jsonb('specific_days').$type<number[]>(),
  specificDate: jsonb('specific_date').$type<number[]>(),
  intervalDays: integer('interval_days'),
  timeOfDay: varchar('time_of_day', { length: 5 }).notNull().default('08:00'),
  timezone: varchar('timezone', { length: 64 }).notNull().default('UTC'),
  startDate: date('start_date').notNull(),
  endDate: date('end_date'),
  isActive: boolean('is_active').notNull().default(true),
  lastRunAt: ts('last_run_at'),
  nextRunAt: ts('next_run_at'),
  ticketStatus: varchar('ticket_status', { length: 128 }),
  ticketPriority: integer('ticket_priority').default(0),
  /** Tickets are due this many days after they are created; null = no due date. */
  dueInDays: integer('due_in_days'),
  teamId: uuid('team_id'),
  companyId: uuid('company_id'),
  assigneeIds: jsonb('assignee_ids').$type<string[]>().default([]),
  tagIds: jsonb('tag_ids').$type<string[]>().notNull().default([]),
  /** Skills copied onto every ticket this template creates, and the main one among them. */
  skillIds: jsonb('skill_ids').$type<string[]>().notNull().default([]),
  primarySkillId: uuid('primary_skill_id'),
  ticketTypeId: integer('ticket_type_id'),
  contactUserId: uuid('contact_user_id'),
  visibility: varchar('visibility', { length: 32 }).notNull().default('team'),
  createdBy: uuid('created_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

/** Website crawls that start on their own, on the same kind of schedule as recurring tickets. */
export const crawlSchedules = pgTable('crawl_schedules', {
  id: uuid('id').primaryKey().defaultRandom(),
  companyWebsiteId: uuid('company_website_id').notNull(),
  frequency: varchar('frequency', { length: 32 }).notNull().default('specific_days'),
  specificDays: jsonb('specific_days').$type<number[]>(),
  specificDate: jsonb('specific_date').$type<number[]>(),
  intervalDays: integer('interval_days'),
  timeOfDay: varchar('time_of_day', { length: 5 }).notNull().default('02:00'),
  timezone: varchar('timezone', { length: 64 }).notNull().default('Asia/Jakarta'),
  startDate: date('start_date').notNull(),
  endDate: date('end_date'),
  maxDepth: integer('max_depth').notNull().default(3),
  maxPages: integer('max_pages').notNull().default(100),
  notifyEmails: jsonb('notify_emails').$type<string[]>().notNull().default([]),
  screenshotHomepage: boolean('screenshot_homepage').notNull().default(false),
  screenshotRandomCount: integer('screenshot_random_count').notNull().default(0),
  maintenanceTemplateKey: varchar('maintenance_template_key', { length: 30 }),
  isActive: boolean('is_active').notNull().default(true),
  lastRunAt: ts('last_run_at'),
  nextRunAt: ts('next_run_at'),
  lastSessionId: uuid('last_session_id'),
  lastNewBroken: integer('last_new_broken'),
  createdBy: uuid('created_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

/** Append-only log of every ticket created by a recurring rule. */
export const recurringTicketRuns = pgTable(
  'recurring_ticket_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    recurringTicketId: uuid('recurring_ticket_id')
      .notNull()
      .references(() => recurringTickets.id, { onDelete: 'cascade' }),
    ticketId: integer('ticket_id'),
    ranAt: ts('ran_at').notNull().defaultNow(),
    status: varchar('status', { length: 16 }).notNull().default('success'),
    error: text('error'),
  },
  (t) => [
    index('recurring_ticket_runs_rule_idx').on(t.recurringTicketId),
    index('recurring_ticket_runs_ran_at_idx').on(t.ranAt),
  ]
)

/** Dashboard announcements: title preview on dashboard, full body in modal; optional role targeting (see KB roles). */
export const dashboardAnnouncements = pgTable('dashboard_announcements', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: varchar('title', { length: 500 }).notNull(),
  body: text('body').notNull().default(''),
  /** Null or empty = all roles; else only listed roles (lowercase). */
  targetRoles: text('target_roles').array(),
  isPublished: boolean('is_published').notNull().default(false),
  startsAt: ts('starts_at'),
  endsAt: ts('ends_at'),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

// ============ App Settings ============
/** Global app branding settings stored as key-value pairs. */
export const appSettings = pgTable('app_settings', {
  key: varchar('key', { length: 64 }).primaryKey(),
  value: text('value'),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

/** In-app ticket notifications (bell): one row per recipient. */
export const ticketNotifications = pgTable(
  'ticket_notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    ticketId: integer('ticket_id').notNull(),
    ticketTitle: varchar('ticket_title', { length: 200 }).notNull().default(''),
    type: varchar('type', { length: 32 }).notNull(),
    title: varchar('title', { length: 200 }).notNull().default(''),
    body: text('body').notNull().default(''),
    read: boolean('read').notNull().default(false),
    readAt: ts('read_at'),
    actorUserId: uuid('actor_user_id'),
    actorName: varchar('actor_name', { length: 200 }).notNull().default(''),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('ticket_notifications_user_created_idx').on(t.userId, t.createdAt)]
)

/** Per-user daily capacity (WIB calendar date). One row per active admin/manager/staff per day. */
export const userDailyCapacity = pgTable(
  'user_daily_capacity',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    capacityDate: date('capacity_date').notNull(),
    /** Hours available that day (0 = off). */
    hours: numeric('hours', { precision: 4, scale: 2 }).notNull().default('8'),
    /** work | weekend | holiday | leave | sick | piket | other */
    reason: varchar('reason', { length: 16 }).notNull().default('work'),
    /** auto = created by the daily job; manual = set by an admin (never overwritten by the job). */
    source: varchar('source', { length: 8 }).notNull().default('auto'),
    updatedBy: uuid('updated_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('user_daily_capacity_user_id_capacity_date_key').on(t.userId, t.capacityDate),
    index('user_daily_capacity_date_idx').on(t.capacityDate),
  ]
)

/** Non-working days (WIB calendar date). */
export const holidays = pgTable('holidays', {
  holidayDate: date('holiday_date').primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  createdBy: uuid('created_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
})

// ============ Skills ============
/** Skill catalog (e.g. "WordPress", "Design"). */
export const skills = pgTable('skills', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 100 }).notNull().unique(),
  color: varchar('color', { length: 20 }).default('#1677ff'),
  createdAt: ts('created_at').notNull().defaultNow(),
})

export const userSkills = pgTable(
  'user_skills',
  {
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    skillId: uuid('skill_id').notNull().references(() => skills.id, { onDelete: 'cascade' }),
    /** Proficiency 1..10 (stored only; not used by the recommendation yet). */
    level: integer('level').notNull().default(5),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.skillId] })]
)

/** The team calendar's own entries: birthday, holiday, leave, duty or other event; may repeat every year. */
export const calendarEvents = pgTable(
  'calendar_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    type: varchar('type', { length: 20 }).notNull().default('event'),
    title: varchar('title', { length: 200 }).notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    repeatYearly: boolean('repeat_yearly').notNull().default(false),
    notes: text('notes'),
    createdBy: uuid('created_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('calendar_events_range_idx').on(t.startDate, t.endDate)]
)

/** Days off asked from the Calendar. Administrators and operations (HR) decide; their own entries are approved at once. */
export const leaveRequests = pgTable(
  'leave_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    /** annual | block | sick | special */
    leaveType: varchar('leave_type', { length: 20 }).notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    reason: text('reason').notNull().default(''),
    /** pending | approved | rejected | cancelled */
    status: varchar('status', { length: 20 }).notNull().default('pending'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'set null' }),
    decidedAt: ts('decided_at'),
    decisionNote: text('decision_note'),
    calendarEventId: uuid('calendar_event_id'),
    /** The ticket that tells HR about the request */
    ticketId: integer('ticket_id').references(() => tickets.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('leave_requests_user_idx').on(t.userId, t.createdAt), index('leave_requests_status_idx').on(t.status), index('leave_requests_range_idx').on(t.startDate, t.endDate)]
)

/** The Google account a person connected to push calendar entries to their own Google Calendar. */
export const googleCalendarConnections = pgTable('google_calendar_connections', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  googleEmail: varchar('google_email', { length: 255 }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  expiresAt: ts('expires_at'),
  calendarId: varchar('calendar_id', { length: 255 }).notNull().default('primary'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

/** Which Google event an entry became in whose calendar, so edits and deletes can follow. */
export const calendarGoogleLinks = pgTable(
  'calendar_google_links',
  {
    eventId: uuid('event_id').notNull().references(() => calendarEvents.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    googleEventId: text('google_event_id').notNull(),
    syncedAt: ts('synced_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.userId] })]
)

/** API keys people make for scripts and AI assistants; only the hash is stored. `scopes` is what the key may use. */
export const apiKeys = pgTable(
  'api_keys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 120 }).notNull(),
    keyPrefix: varchar('key_prefix', { length: 16 }).notNull(),
    keyHash: varchar('key_hash', { length: 64 }).notNull().unique(),
    scopes: jsonb('scopes').$type<string[]>().notNull().default([]),
    expiresAt: ts('expires_at'),
    isActive: boolean('is_active').notNull().default(true),
    rateLimitPerHour: integer('rate_limit_per_hour').notNull().default(100),
    lastUsedAt: ts('last_used_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('api_keys_user_idx').on(t.userId)]
)

/** Every call made with an API key, including refused ones (with the reason). */
export const apiKeyUsage = pgTable(
  'api_key_usage',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    keyId: uuid('key_id').notNull().references(() => apiKeys.id, { onDelete: 'cascade' }),
    method: varchar('method', { length: 8 }).notNull(),
    path: varchar('path', { length: 200 }).notNull(),
    allowed: boolean('allowed').notNull().default(true),
    deniedReason: varchar('denied_reason', { length: 40 }),
    ip: varchar('ip', { length: 64 }),
    userAgent: varchar('user_agent', { length: 200 }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('api_key_usage_key_idx').on(t.keyId, t.createdAt), index('api_key_usage_created_idx').on(t.createdAt)]
)

/** "My Filters" on the tickets page: a name and the filter query string, one of them can be the default view. */
export const ticketSavedFilters = pgTable(
  'ticket_saved_filters',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 100 }).notNull(),
    query: text('query').notNull().default(''),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('ticket_saved_filters_user_idx').on(t.userId, t.createdAt)]
)

/** A staff member's own sidebar: item order and hidden items (differences from the default only). */
export const userMenuPreferences = pgTable('user_menu_preferences', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  itemOrder: jsonb('item_order').$type<string[]>().notNull().default([]),
  hiddenItems: jsonb('hidden_items').$type<string[]>().notNull().default([]),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

/** People in charge of a customer company: several allowed, one primary. */
export const companyPics = pgTable(
  'company_pics',
  {
    companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    role: varchar('role', { length: 16 }).notNull().default('secondary'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.companyId, t.userId] })]
)

/** Log of every skill level change: old_level null = skill added, new_level null = skill removed. */
export const userSkillHistory = pgTable(
  'user_skill_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    skillId: uuid('skill_id').notNull().references(() => skills.id, { onDelete: 'cascade' }),
    oldLevel: integer('old_level'),
    newLevel: integer('new_level'),
    changedBy: uuid('changed_by'),
    changedAt: ts('changed_at').notNull().defaultNow(),
  },
  (t) => [index('user_skill_history_user_idx').on(t.userId, t.changedAt)]
)

/** Skills a ticket needs (starts from the company + type defaults, editable per ticket). */
export const ticketSkills = pgTable(
  'ticket_skills',
  {
    ticketId: integer('ticket_id').notNull().references(() => tickets.id, { onDelete: 'cascade' }),
    skillId: uuid('skill_id').notNull().references(() => skills.id, { onDelete: 'cascade' }),
    /** The skill that matters most for this ticket (at most one). */
    isPrimary: boolean('is_primary').notNull().default(false),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.ticketId, t.skillId] })]
)

/** Pre-skills: new tickets of this type for this company start with these skills. */
export const companyTypeSkills = pgTable(
  'company_type_skills',
  {
    companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
    typeId: integer('type_id').notNull().references(() => ticketTypes.id, { onDelete: 'cascade' }),
    skillId: uuid('skill_id').notNull().references(() => skills.id, { onDelete: 'cascade' }),
    isPrimary: boolean('is_primary').notNull().default(false),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.companyId, t.typeId, t.skillId] })]
)

// ============ Shifts ============
/** Work shifts (WIB). An end earlier than the start means the shift crosses midnight. */
export const shifts = pgTable('shifts', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: varchar('title', { length: 100 }).notNull().unique(),
  startTime: time('start_time').notNull(),
  endTime: time('end_time').notNull(),
  description: text('description'),
  createdAt: ts('created_at').notNull().defaultNow(),
})

/** A person on a shift for a period (WIB calendar days). Applied to users.shift_id when the period starts. */
export const shiftSchedules = pgTable(
  'shift_schedules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shiftId: uuid('shift_id').notNull().references(() => shifts.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    appliedAt: ts('applied_at'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('shift_schedules_user_idx').on(t.userId, t.startDate)]
)

// ============ Website maintenance reports (migration 099) ============
export const maintenanceTemplates = pgTable('maintenance_templates', {
  id: uuid('id').primaryKey().defaultRandom(),
  key: varchar('key', { length: 30 }).notNull().unique(),
  name: varchar('name', { length: 100 }).notNull(),
  headerTitle: text('header_title'),
  headerSubtitle: text('header_subtitle'),
  headerImageUrl: text('header_image_url'),
  footerText: text('footer_text'),
  footerImageUrl: text('footer_image_url'),
  colorPrimary: varchar('color_primary', { length: 9 }),
  colorSection: varchar('color_section', { length: 9 }),
  isActive: boolean('is_active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: ts('created_at').notNull().defaultNow(),
})

export const maintenanceTemplateItems = pgTable(
  'maintenance_template_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    templateId: uuid('template_id').notNull().references(() => maintenanceTemplates.id, { onDelete: 'cascade' }),
    pos: integer('pos').notNull(),
    section: varchar('section', { length: 100 }).notNull(),
    label: text('label').notNull(),
    /** The first option is the good outcome; any other is a problem. */
    options: text('options').array().notNull().default(['Done']),
    /** How the system fills the item; null = by hand. */
    source: varchar('source', { length: 40 }),
  },
  (t) => [index('maintenance_template_items_tpl_idx').on(t.templateId, t.pos)]
)

export const maintenanceReports = pgTable(
  'maintenance_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    websiteId: uuid('website_id').notNull().references(() => companyWebsites.id, { onDelete: 'cascade' }),
    companyId: uuid('company_id').notNull(),
    templateKey: varchar('template_key', { length: 30 }).notNull(),
    templateName: varchar('template_name', { length: 100 }).notNull(),
    periodDate: date('period_date').notNull().defaultNow(),
    crawlSessionId: uuid('crawl_session_id'),
    developerId: uuid('developer_id').references(() => users.id, { onDelete: 'set null' }),
    status: varchar('status', { length: 20 }).notNull().default('draft'),
    conclusion: text('conclusion'),
    shareToken: varchar('share_token', { length: 64 }).unique(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
    finalizedAt: ts('finalized_at'),
    /** What was updated (core, plugins, themes: before -> after), kept when the report is made final. */
    updateSummary: jsonb('update_summary'),
  },
  (t) => [index('maintenance_reports_website_idx').on(t.websiteId, t.periodDate), index('maintenance_reports_company_idx').on(t.companyId, t.periodDate)]
)

export const maintenanceReportItems = pgTable(
  'maintenance_report_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reportId: uuid('report_id').notNull().references(() => maintenanceReports.id, { onDelete: 'cascade' }),
    pos: integer('pos').notNull(),
    section: varchar('section', { length: 100 }).notNull(),
    label: text('label').notNull(),
    options: text('options').array().notNull().default(['Done']),
    source: varchar('source', { length: 40 }),
    status: text('status'),
    note: text('note'),
    linkUrl: text('link_url'),
    developerId: uuid('developer_id').references(() => users.id, { onDelete: 'set null' }),
    checkedOn: date('checked_on'),
    autoFilled: boolean('auto_filled').notNull().default(false),
    edited: boolean('edited').notNull().default(false),
  },
  (t) => [index('maintenance_report_items_report_idx').on(t.reportId, t.pos)]
)

// ============ User company history ============
/** Every change of a person's company, with where it came from (admin edit, email CC, company leader ...). */
export const userCompanyChanges = pgTable(
  'user_company_changes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    fromCompanyId: uuid('from_company_id'),
    toCompanyId: uuid('to_company_id'),
    source: varchar('source', { length: 40 }).notNull(),
    actorUserId: uuid('actor_user_id'),
    ticketId: integer('ticket_id'),
    note: text('note'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('user_company_changes_user_idx').on(t.userId, t.createdAt)]
)

/** OAuth clients registered by MCP apps such as ChatGPT (dynamic client registration). Public clients: no secret, PKCE instead. */
export const oauthClients = pgTable('oauth_clients', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 120 }).notNull(),
  redirectUris: jsonb('redirect_uris').$type<string[]>().notNull().default([]),
  createdAt: ts('created_at').notNull().defaultNow(),
})

/** A single-use authorization code, kept for minutes. Only its hash is stored. */
export const oauthCodes = pgTable('oauth_codes', {
  codeHash: varchar('code_hash', { length: 64 }).primaryKey(),
  clientId: uuid('client_id').notNull().references(() => oauthClients.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  scopes: jsonb('scopes').$type<string[]>().notNull().default([]),
  redirectUri: text('redirect_uri').notNull(),
  codeChallenge: varchar('code_challenge', { length: 128 }).notNull(),
  expiresAt: ts('expires_at').notNull(),
})

/** One connection of an app to a person: owns the api_keys row used as the access token, and the refresh token's hash. */
export const oauthGrants = pgTable(
  'oauth_grants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clientId: uuid('client_id').notNull().references(() => oauthClients.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    keyId: uuid('key_id').notNull().unique().references(() => apiKeys.id, { onDelete: 'cascade' }),
    refreshHash: varchar('refresh_hash', { length: 64 }).notNull(),
    refreshExpiresAt: ts('refresh_expires_at').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('oauth_grants_refresh_idx').on(t.refreshHash)]
)

// ============ WordPress monitoring (wp-plugin) ============
export const wpSites = pgTable('wp_sites', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Normalised site URL (lowercase, no trailing slash); the plugin sends it in X-DT360-Site. */
  siteUrl: text('site_url').notNull().unique(),
  name: varchar('name', { length: 255 }),
  companyId: uuid('company_id').references(() => companies.id, { onDelete: 'set null' }),
  /** Shared secret for the HMAC signature; shown once when the site is registered. */
  secretKey: text('secret_key').notNull(),
  wpVersion: varchar('wp_version', { length: 50 }),
  phpVersion: varchar('php_version', { length: 50 }),
  lastReport: jsonb('last_report'),
  lastSeenAt: ts('last_seen_at'),
  /** This server's own check of the site (not the plugin's report), so a site that is down shows even though it cannot report. */
  uptimeOk: boolean('uptime_ok'),
  uptimeStatus: integer('uptime_status'),
  uptimeMs: integer('uptime_ms'),
  uptimeCheckedAt: ts('uptime_checked_at'),
  uptimeFailCount: integer('uptime_fail_count').notNull().default(0),
  uptimeDownSince: ts('uptime_down_since'),
  /** No notifications until then (planned maintenance). */
  snoozedUntil: ts('snoozed_until'),
  /** Signature of the last accepted report, so the same signed request cannot be replayed. */
  lastSignature: varchar('last_signature', { length: 64 }),
  createdAt: ts('created_at').notNull().defaultNow(),
})

export const wpSiteReports = pgTable(
  'wp_site_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    siteId: uuid('site_id').notNull().references(() => wpSites.id, { onDelete: 'cascade' }),
    payload: jsonb('payload').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('wp_site_reports_site_created_idx').on(t.siteId, t.createdAt)],
)

/** One alarm of one kind on one site: opened when the condition appears, cleared when it is gone, never repeated while open. */
export const wpSiteAlarms = pgTable(
  'wp_site_alarms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    siteId: uuid('site_id').notNull().references(() => wpSites.id, { onDelete: 'cascade' }),
    code: varchar('code', { length: 40 }).notNull(),
    level: varchar('level', { length: 10 }).notNull(),
    message: text('message').notNull(),
    openedAt: ts('opened_at').notNull().defaultNow(),
    clearedAt: ts('cleared_at'),
    notifiedAt: ts('notified_at'),
  },
  (t) => [index('wp_site_alarms_site_idx').on(t.siteId, t.openedAt)]
)

/** Google PageSpeed (Lighthouse) score of a website's address, one row per measurement and device (migration 111). */
export const pagespeedResults = pgTable(
  'pagespeed_results',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    websiteId: uuid('website_id').notNull().references(() => companyWebsites.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    strategy: varchar('strategy', { length: 10 }).notNull(),
    score: integer('score').notNull(),
    lcpMs: integer('lcp_ms'),
    /** Cumulative layout shift times 1000 (0.025 is saved as 25). */
    clsMilli: integer('cls_milli'),
    tbtMs: integer('tbt_ms'),
    fcpMs: integer('fcp_ms'),
    measuredAt: ts('measured_at').notNull().defaultNow(),
  },
  (t) => [index('pagespeed_results_site_idx').on(t.websiteId, t.strategy, t.measuredAt)]
)

/** The accessibility scan (axe-core, WCAG 2.0 and 2.1 A and AA) of one page of a website, one row per scan (migration 112). */
export const accessibilityScans = pgTable(
  'accessibility_scans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    websiteId: uuid('website_id').notNull().references(() => companyWebsites.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    /** [{ id, impact, help, nodes }] */
    violations: jsonb('violations').$type<{ id: string; impact: 'critical' | 'serious' | 'moderate' | 'minor' | null; help: string; nodes: number }[]>().notNull().default([]),
    critical: integer('critical').notNull().default(0),
    serious: integer('serious').notNull().default(0),
    moderate: integer('moderate').notNull().default(0),
    minor: integer('minor').notNull().default(0),
    scannedAt: ts('scanned_at').notNull().defaultNow(),
  },
  (t) => [index('accessibility_scans_site_idx').on(t.websiteId, t.url, t.scannedAt)]
)

/** A label for companies: title, a sign of up to three letters shown as a badge, and a colour (migration 113). */
export const companyCategories = pgTable('company_categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: varchar('title', { length: 100 }).notNull(),
  specialSign: varchar('special_sign', { length: 3 }).notNull(),
  color: varchar('color', { length: 20 }).notNull().default('#1677ff'),
  /** What the category means; shown on the Reference page for staff. */
  description: text('description').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

/** Which categories a company has (a company can have several). */
export const companyCategoryLinks = pgTable(
  'company_category_links',
  {
    companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
    categoryId: uuid('category_id').notNull().references(() => companyCategories.id, { onDelete: 'cascade' }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.companyId, t.categoryId] }), index('company_category_links_category_idx').on(t.categoryId)]
)

/** A real event written up as a lesson for the team (blog). Shown under Reference to staff only. */
export const caseStudies = pgTable(
  'case_studies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: varchar('title', { length: 300 }).notNull(),
    content: text('content').notNull().default(''),
    tags: text('tags').array().notNull().default([]),
    /** The days the event happened */
    incidentFrom: date('incident_from'),
    incidentTo: date('incident_to'),
    releaseDate: date('release_date'),
    /** draft | published | trash */
    status: varchar('status', { length: 20 }).notNull().default('draft'),
    thumbnailUrl: text('thumbnail_url'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    /** Name of the AI assistant when it was written through the API */
    createdVia: varchar('created_via', { length: 60 }),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [index('case_studies_status_release_idx').on(t.status, t.releaseDate), index('case_studies_incident_idx').on(t.incidentFrom, t.incidentTo)]
)

/** Who opened which case study, for the administrators' "read / not read" view. */
export const caseStudyReads = pgTable(
  'case_study_reads',
  {
    caseStudyId: uuid('case_study_id').notNull().references(() => caseStudies.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    firstReadAt: ts('first_read_at').notNull().defaultNow(),
    lastReadAt: ts('last_read_at').notNull().defaultNow(),
    readCount: integer('read_count').notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.caseStudyId, t.userId] })]
)

/** A mistake by a team member, rated 1 (light) to 9 (heavy). Never deleted, only cancelled. */
export const qualityReports = pgTable(
  'quality_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    ticketId: integer('ticket_id'),
    severity: smallint('severity').notNull(),
    reason: text('reason').notNull(),
    /** technical | late | non_technical | other */
    category: varchar('category', { length: 20 }).notNull().default('technical'),
    /** The day the mistake happened (may be before the day it was written down) */
    incidentDate: date('incident_date').notNull(),
    /** active | cancelled */
    status: varchar('status', { length: 20 }).notNull().default('active'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
    cancelledBy: uuid('cancelled_by').references(() => users.id, { onDelete: 'set null' }),
    cancelledAt: ts('cancelled_at'),
    cancelReason: text('cancel_reason'),
  },
  (t) => [index('quality_reports_user_idx').on(t.userId, t.incidentDate), index('quality_reports_ticket_idx').on(t.ticketId), index('quality_reports_date_idx').on(t.incidentDate)]
)

export const companyHabits = pgTable('company_habits', {
  id: uuid('id').primaryKey().defaultRandom(),
  companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
  content: text('content').notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

export const userLeaveBalances = pgTable('user_leave_balances', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  year: integer('year').notNull(),
  leaveType: varchar('leave_type', { length: 20 }).notNull(),
  quotaDays: integer('quota_days').notNull(),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

export const employeeInfos = pgTable('employee_infos', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: varchar('title', { length: 200 }).notNull(),
  groupName: varchar('group_name', { length: 100 }).notNull(),
  content: text('content').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})
