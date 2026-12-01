'use client'

import {
  ApiOutlined,
  AppstoreOutlined,
  BankOutlined,
  BarChartOutlined,
  BellOutlined,
  CalendarOutlined,
  CheckSquareOutlined,
  ClockCircleOutlined,
  CloudDownloadOutlined,
  CloudServerOutlined,
  FileTextOutlined,
  GlobalOutlined,
  InfoCircleOutlined,
  MailOutlined,
  NotificationOutlined,
  RobotOutlined,
  SettingOutlined,
  TagOutlined,
  TagsOutlined,
  TeamOutlined,
  ThunderboltOutlined,
  ToolOutlined,
  UnorderedListOutlined,
  UserOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import { Col, Layout, Row, Typography } from 'antd'
import type { CSSProperties, ReactNode } from 'react'
import { useState } from 'react'

import { SpaNavLink } from '@/components/common/SpaNavLink'
import AdminMainColumn from '@/components/layout/AdminMainColumn'
import AdminSidebar from '@/components/layout/AdminSidebar'
import {
  canAccessAiSettings,
  canAccessAutomationRules,
  canAccessChecklistTemplates,
  canAccessCompanies,
  canAccessCompanyLog,
  canAccessCustomerTimeReport,
  canAccessCustomerWeeklyRecap,
  canAccessEmailIntegration,
  canAccessKnowledgeBase,
  canAccessMessageTemplates,
  canAccessMyTeams,
  canAccessRecapSnapshots,
  canAccessRecurringTickets,
  canAccessSlackNotifications,
  canAccessTeams,
  canAccessTicketAttributes,
  canAccessUsers,
  canManageDashboardAnnouncements,
  canManageGlobalAnnouncement,
  canManageTeamAvailability,
  isAdmin,
} from '@/lib/auth-utils'

const { Content } = Layout
const { Title, Text } = Typography

const tileStyle: CSSProperties = {
  display: 'flex',
  height: '100%',
  padding: 20,
  gap: 20,
  alignItems: 'center',
  borderRadius: 12,
  background: 'var(--settings-hub-tile-bg)',
  border: '1px solid var(--settings-hub-tile-border)',
  transition: 'background 0.2s, box-shadow 0.2s',
}

interface HubTileProps {
  title: string
  description?: string
  href: string
  icon: ReactNode
}

function HubTile({ title, description, href, icon }: HubTileProps) {
  return (
    <SpaNavLink
      href={href}
      style={{ display: 'block', height: '100%', color: 'inherit' }}
      className="settings-hub-tile-link"
    >
      <div
        className="settings-hub-tile"
        style={tileStyle}
      >
        <div style={{ fontSize: 22, color: '#1890ff', marginBottom: 12 }}>{icon}</div>
        <div>
        <Text strong style={{ fontSize: 15, display: 'block', color: 'var(--settings-hub-tile-title)' }}>
          {title}
        </Text>
        {description ? (
          <Text style={{ fontSize: 13, display: 'block', color: 'var(--settings-hub-tile-desc)' }}>
            {description}
          </Text>
        ) : null}
        </div>
        
      </div>
    </SpaNavLink>
  )
}

interface SectionProps {
  heading: string
  children: ReactNode
}

function Section({ heading, children }: SectionProps) {
  return (
    <section style={{ marginBottom: 32 }}>
      <Title level={4} className="settings-section-heading" style={{ marginTop: 0, marginBottom: 16 }}>
        {heading}
      </Title>
      {children}
    </section>
  )
}

interface SettingsContentProps {
  user: { id: string; email?: string | null; name?: string | null; role?: string | null }
}

export default function SettingsContent({ user: currentUser }: SettingsContentProps) {
  const [collapsed, setCollapsed] = useState(false)
  const role = (currentUser.role ?? '').toLowerCase()

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <AdminSidebar
        user={{
          ...currentUser,
          role: currentUser.role ?? undefined,
        }}
        collapsed={collapsed}
        onCollapse={setCollapsed}
      />

      <AdminMainColumn collapsed={collapsed} user={currentUser}>
        <Content className="settings-page" style={{ padding: 24, margin: '0 auto', width: '100%' }}>
          <div style={{ marginBottom: 24 }}>
            <Title level={2} className="settings-section-heading" style={{ margin: 0 }}>
              Settings
            </Title>
            <Text style={{ color: 'var(--settings-hub-tile-desc)' }}>
              Configure ticket catalogs, automation, and general options
            </Text>
          </div>

          {/* ── Ticket Attributes ─────────────────────────────────── */}
          {canAccessTicketAttributes(role) && (
            <Section heading="Ticket Attributes">
              <Row gutter={[16, 16]}>
                <Col xs={24} sm={12} md={8}>
                  <HubTile
                    title="Ticket Statuses"
                    description="Workflow states and kanban columns"
                    href="/settings/ticket-statuses"
                    icon={<SettingOutlined />}
                  />
                </Col>
                <Col xs={24} sm={12} md={8}>
                  <HubTile
                    title="Ticket Types"
                    description="Request categories (bug, feature, etc)"
                    href="/settings/ticket-types"
                    icon={<AppstoreOutlined />}
                  />
                </Col>
                <Col xs={24} sm={12} md={8}>
                  <HubTile
                    title="Tags"
                    description="Labels for organizing tickets"
                    href="/settings/tags"
                    icon={<TagOutlined />}
                  />
                </Col>
                {isAdmin(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Job Types"
                      description="Work categories for the time tracker"
                      href="/settings/job-types-catalog"
                      icon={<ToolOutlined />}
                    />
                  </Col>
                )}
                {canAccessChecklistTemplates(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Checklist Templates"
                      description="Reusable checklist templates with groups, applied to tickets"
                      href="/settings/checklist-templates"
                      icon={<CheckSquareOutlined />}
                    />
                  </Col>
                )}
              </Row>
            </Section>
          )}

          {/* ── Automation & Notifications ────────────────────────── */}
          {(canAccessEmailIntegration(role) ||
            canAccessSlackNotifications(role) ||
            canAccessMessageTemplates(role) ||
            canAccessAutomationRules(role) ||
            canAccessRecurringTickets(role)) && (
            <Section heading="Automation & Notifications">
              <Row gutter={[16, 16]}>
                {canAccessEmailIntegration(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Email Integration"
                      description="Inbound mail and threading"
                      href="/settings/email-integration"
                      icon={<MailOutlined />}
                    />
                  </Col>
                )}
                {canAccessEmailIntegration(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Held & Blocked Emails"
                      description="Emails that didn't become tickets, and the sender blocklist"
                      href="/settings/email-skip-list"
                      icon={<MailOutlined />}
                    />
                  </Col>
                )}
                {canAccessSlackNotifications(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Slack Notifications"
                      description="Ticket alerts to a Slack channel"
                      href="/settings/slack-notifications"
                      icon={<BellOutlined />}
                    />
                  </Col>
                )}
                {canAccessMessageTemplates(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Message Templates"
                      description="Notification and reply templates"
                      href="/settings/message-templates"
                      icon={<FileTextOutlined />}
                    />
                  </Col>
                )}
                {canAccessAutomationRules(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Automation Rules"
                      description="Triggers and actions on tickets"
                      href="/settings/automation-rules"
                      icon={<ThunderboltOutlined />}
                    />
                  </Col>
                )}
                {isAdmin(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="AI Connections"
                      description="Every AI assistant connected to DeskTeam360, with its access and usage"
                      href="/settings/api-keys"
                      icon={<ApiOutlined />}
                    />
                  </Col>
                )}
                {['admin', 'operations', 'manager'].includes((role ?? '').toLowerCase()) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="WordPress Monitoring"
                      description="How the monitored WordPress sites are doing: updates, SSL, backups, security and uptime"
                      href="/wp-monitor"
                      icon={<CloudServerOutlined />}
                    />
                  </Col>
                )}
                {['admin', 'operations'].includes((role ?? '').toLowerCase()) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Inactive Assignees"
                      description="Open tickets assigned to people who are no longer active, to hand over"
                      href="/settings/inactive-assignees"
                      icon={<WarningOutlined />}
                    />
                  </Col>
                )}
                {role !== 'customer' && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Website Maintenance"
                      description="Every website with its last report and crawl, and which ones are due"
                      href="/maintenance-reports"
                      icon={<FileTextOutlined />}
                    />
                  </Col>
                )}
                {['admin', 'operations'].includes((role ?? '').toLowerCase()) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Company Categories"
                      description="Short signs on a colour that show as badges next to a company in tickets (staff only)"
                      href="/settings/company-categories"
                      icon={<TagsOutlined />}
                    />
                  </Col>
                )}
                {['admin', 'operations'].includes((role ?? '').toLowerCase()) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Maintenance Report Templates"
                      description="The checklist, header and footer of the weekly and monthly website maintenance reports"
                      href="/settings/maintenance-templates"
                      icon={<FileTextOutlined />}
                    />
                  </Col>
                )}
                {canAccessRecurringTickets(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Recurring Tickets"
                      description="Auto-create tickets on a schedule"
                      href="/settings/recurring-tickets"
                      icon={<CalendarOutlined />}
                    />
                  </Col>
                )}
              </Row>
            </Section>
          )}

          {/* ── People & Access ───────────────────────────────────── */}
          {(canAccessUsers(role) || canAccessCompanies(role) || canAccessTeams(role)) && (
            <Section heading="People & Access">
              <Row gutter={[16, 16]}>
                {canAccessUsers(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Users"
                      description="Login accounts, roles, and company assignment"
                      href="/settings/users"
                      icon={<UserOutlined />}
                    />
                  </Col>
                )}
                {canAccessCompanies(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Companies"
                      description="Organizations, portal members, and company data"
                      href="/settings/companies"
                      icon={<BankOutlined />}
                    />
                  </Col>
                )}
                {canAccessTeams(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Teams"
                      description="Groups for assignments and ticket visibility"
                      href="/settings/teams"
                      icon={<TeamOutlined />}
                    />
                  </Col>
                )}
                <Col xs={24} sm={12} md={8}>
                  <HubTile
                    title="Feature Access"
                    description="Role-based access overview for all features"
                    href="/settings/feature-access"
                    icon={<UnorderedListOutlined />}
                  />
                </Col>
                {isAdmin(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Freshdesk Import"
                      description="Import companies and contacts from Freshdesk"
                      href="/settings/freshdesk-import"
                      icon={<CloudDownloadOutlined />}
                    />
                  </Col>
                )}
                {isAdmin(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Connection Status"
                      description="Check database, storage, Firebase, email, and AI connectivity"
                      href="/settings/connection-status"
                      icon={<ToolOutlined />}
                    />
                  </Col>
                )}
              </Row>
            </Section>
          )}

          {/* ── Reports ───────────────────────────────────────────── */}
          {(canAccessMyTeams(role) ||
            canAccessCustomerTimeReport(role) ||
            canAccessRecapSnapshots(role) ||
            canAccessCustomerWeeklyRecap(role) ||
            canManageTeamAvailability(role) ||
            canAccessCompanyLog(role)) && (
            <Section heading="Reports">
              <Row gutter={[16, 16]}>
                {canAccessMyTeams(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="E Report"
                      description="Employee work time and hourly activity per team"
                      href="/my-teams"
                      icon={<TeamOutlined />}
                    />
                  </Col>
                )}
                {canAccessCustomerTimeReport(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Customer Report"
                      description="Customer-facing time summary per company"
                      href="/customer-time-report"
                      icon={<BarChartOutlined />}
                    />
                  </Col>
                )}
                {canAccessTeams(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Team Report"
                      description="Utilization per person, split by company, with loose days"
                      href="/team-report"
                      icon={<TeamOutlined />}
                    />
                  </Col>
                )}
                {canAccessCustomerTimeReport(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="New Customer Report"
                      description="Pick a team or companies, set the dates, and load the report"
                      href="/new-customer-report"
                      icon={<BarChartOutlined />}
                    />
                  </Col>
                )}
                {isAdmin(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Shifts"
                      description="Work shifts (WIB) that can be given to people"
                      href="/settings/shifts"
                      icon={<ClockCircleOutlined />}
                    />
                  </Col>
                )}
                {canAccessTeams(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Skills"
                      description="Skill list used on people, tickets and company defaults"
                      href="/settings/skills"
                      icon={<TeamOutlined />}
                    />
                  </Col>
                )}
                {canAccessCustomerTimeReport(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Pool Report"
                      description="Open tickets per customer with daily and weekly time spent"
                      href="/pool-report"
                      icon={<BarChartOutlined />}
                    />
                  </Col>
                )}
                {canAccessCustomerTimeReport(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Time Report"
                      description="Detailed tracked time log across all tickets"
                      href="/reports"
                      icon={<ClockCircleOutlined />}
                    />
                  </Col>
                )}
                {canAccessRecapSnapshots(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Recap Snapshots"
                      description="Saved customer time report recaps (month or week)"
                      href="/settings/recap-snapshots"
                      icon={<BarChartOutlined />}
                    />
                  </Col>
                )}
                {canAccessCustomerWeeklyRecap(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Customer Weekly Recap"
                      description="Utilization and client time per customer per week"
                      href="/settings/customer-weekly-recap"
                      icon={<CalendarOutlined />}
                    />
                  </Col>
                )}
                {canManageTeamAvailability(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Team Availability"
                      description="Leave, sick days, on-duty (piket) and public holidays per person"
                      href="/settings/team-availability"
                      icon={<CalendarOutlined />}
                    />
                  </Col>
                )}
                {canAccessCompanyLog(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Company Log"
                      description="Daily snapshots of active team, manager, and time per company"
                      href="/settings/company-log"
                      icon={<FileTextOutlined />}
                    />
                  </Col>
                )}
              </Row>
            </Section>
          )}

          {/* ── Content ───────────────────────────────────────────── */}
          {(canAccessKnowledgeBase(role) ||
            canManageGlobalAnnouncement(role) ||
            canManageDashboardAnnouncements(role)) && (
            <Section heading="Content">
              <Row gutter={[16, 16]}>
                {canAccessKnowledgeBase(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Knowledge Base"
                      description="Help articles for customers"
                      href="/settings/knowledge-base"
                      icon={<InfoCircleOutlined />}
                    />
                  </Col>
                )}
                {canManageGlobalAnnouncement(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Global Announcement"
                      description="Running banner with start and end schedule"
                      href="/settings/global-announcement"
                      icon={<NotificationOutlined />}
                    />
                  </Col>
                )}
                {canManageDashboardAnnouncements(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="Dashboard Announcements"
                      description="Title on dashboard, full text in a modal; by role"
                      href="/settings/dashboard-announcements"
                      icon={<BellOutlined />}
                    />
                  </Col>
                )}
              </Row>
            </Section>
          )}

          {/* ── App ───────────────────────────────────────────────── */}
          {isAdmin(role) && (
            <Section heading="App">
              <Row gutter={[16, 16]}>
                <Col xs={24} sm={12} md={8}>
                  <HubTile
                    title="App Branding"
                    description="App name, logo, and favicon"
                    href="/settings/app-branding"
                    icon={<GlobalOutlined />}
                  />
                </Col>
                {canAccessAiSettings(role) && (
                  <Col xs={24} sm={12} md={8}>
                    <HubTile
                      title="AI Integration"
                      description="Codex/OpenAI provider and active model"
                      href="/settings/ai"
                      icon={<RobotOutlined />}
                    />
                  </Col>
                )}
              </Row>
            </Section>
          )}

        </Content>
      </AdminMainColumn>
    </Layout>
  )
}
