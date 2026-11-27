export const initialUsers = [
  {
    id: "usr_admin",
    name: "Sarah Jenkins",
    email: "sarah.jenkins@leadflow.io",
    role: "Admin",
    title: "VP of Sales & Revenue Operations",
    avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150&auto=format&fit=crop&q=80",
    phone: "+1 (555) 019-2834",
    team: "Executive Leadership",
    status: "active"
  },
  {
    id: "usr_tl_1",
    name: "Marcus Vance",
    email: "marcus.vance@leadflow.io",
    role: "Team Leader",
    title: "Regional Sales Lead (Enterprise)",
    avatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&auto=format&fit=crop&q=80",
    phone: "+1 (555) 018-9921",
    team: "North America Team Alpha",
    status: "active"
  },
  {
    id: "usr_rep_1",
    name: "Alex Morgan",
    email: "alex.morgan@leadflow.io",
    role: "Sales Executive",
    title: "Senior Account Executive",
    avatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80",
    phone: "+1 (555) 234-5678",
    team: "North America Team Alpha",
    status: "active",
    capacity: 25,
    metrics: { callsToday: 18, convertedMonth: 8, targetMonth: 12 }
  },
  {
    id: "usr_rep_2",
    name: "Priya Sharma",
    email: "priya.sharma@leadflow.io",
    role: "Sales Executive",
    title: "Inbound Solutions Specialist",
    avatar: "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=150&auto=format&fit=crop&q=80",
    phone: "+1 (555) 345-6789",
    team: "North America Team Alpha",
    status: "active",
    capacity: 25,
    metrics: { callsToday: 24, convertedMonth: 11, targetMonth: 12 }
  },
  {
    id: "usr_rep_3",
    name: "David Chen",
    email: "david.chen@leadflow.io",
    role: "Sales Executive",
    title: "Commercial Account Rep",
    avatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=150&auto=format&fit=crop&q=80",
    phone: "+1 (555) 456-7890",
    team: "North America Team Alpha",
    status: "active",
    capacity: 25,
    metrics: { callsToday: 15, convertedMonth: 6, targetMonth: 10 }
  },
  {
    id: "usr_rep_4",
    name: "Elena Rostova",
    email: "elena.rostova@leadflow.io",
    role: "Sales Executive",
    title: "Enterprise SDR",
    avatar: "https://images.unsplash.com/photo-1580489944761-15a19d654956?w=150&auto=format&fit=crop&q=80",
    phone: "+1 (555) 567-8901",
    team: "North America Team Alpha",
    status: "active",
    capacity: 25,
    metrics: { callsToday: 21, convertedMonth: 9, targetMonth: 12 }
  }
];

export const initialLeads = [
  {
    id: "lead_101",
    name: "Robert Langdon",
    company: "Apex Global Dynamics",
    email: "robert.l@apexglobal.com",
    phone: "+1 (415) 890-1200",
    source: "Facebook Ads",
    sourceCampaign: "Enterprise_Q4_Scaling",
    status: "Connected",
    priority: "High",
    value: 24500,
    assignedTo: "usr_rep_1",
    assignedAt: new Date(Date.now() - 3600000 * 20).toISOString(),
    tags: ["High Budget", "ERP Migration", "Hot"],
    notes: [
      {
        id: "note_1",
        authorId: "usr_rep_1",
        authorName: "Alex Morgan",
        text: "Spoke with Robert. They are replacing their legacy CRM before fiscal year end. Budget pre-approved for $25k.",
        timestamp: new Date(Date.now() - 3600000 * 18).toISOString()
      }
    ],
    callsCount: 2,
    lastContactedAt: new Date(Date.now() - 3600000 * 18).toISOString(),
    createdAt: new Date(Date.now() - 3600000 * 24).toISOString(),
    updatedAt: new Date(Date.now() - 3600000 * 18).toISOString()
  },
  {
    id: "lead_102",
    name: "Samantha Wright",
    company: "Veritas HealthTech",
    email: "s.wright@veritashealth.org",
    phone: "+1 (617) 443-8822",
    source: "Google Ads",
    sourceCampaign: "Healthcare_Compliance_Search",
    status: "Meeting Fixed",
    priority: "High",
    value: 38000,
    assignedTo: "usr_rep_2",
    assignedAt: new Date(Date.now() - 3600000 * 16).toISOString(),
    tags: ["HIPAA Compliance", "Decision Maker", "Q4 Close"],
    notes: [
      {
        id: "note_2",
        authorId: "usr_rep_2",
        authorName: "Priya Sharma",
        text: "Discovery call went exceptionally well. Executive demo booked for Thursday with CTO and Medical Director.",
        timestamp: new Date(Date.now() - 3600000 * 8).toISOString()
      }
    ],
    callsCount: 3,
    lastContactedAt: new Date(Date.now() - 3600000 * 8).toISOString(),
    createdAt: new Date(Date.now() - 3600000 * 20).toISOString(),
    updatedAt: new Date(Date.now() - 3600000 * 8).toISOString()
  },
  {
    id: "lead_103",
    name: "Tariq Mansoor",
    company: "Falcon Logistics Middle East",
    email: "tmansoor@falconlogistics.ae",
    phone: "+971 50 123 4567",
    source: "Website",
    sourceCampaign: "Inbound_Pricing_Page",
    status: "Interested",
    priority: "Medium",
    value: 16000,
    assignedTo: "usr_rep_3",
    assignedAt: new Date(Date.now() - 3600000 * 12).toISOString(),
    tags: ["Logistics", "WhatsApp Preferred", "Fleet Tracking"],
    notes: [
      {
        id: "note_3",
        authorId: "usr_rep_3",
        authorName: "David Chen",
        text: "Sent product brochure and custom workflow video over WhatsApp. Customer engaged and requested quotation.",
        timestamp: new Date(Date.now() - 3600000 * 6).toISOString()
      }
    ],
    callsCount: 1,
    lastContactedAt: new Date(Date.now() - 3600000 * 6).toISOString(),
    createdAt: new Date(Date.now() - 3600000 * 15).toISOString(),
    updatedAt: new Date(Date.now() - 3600000 * 6).toISOString()
  },
  {
    id: "lead_104",
    name: "Chloe Dupont",
    company: "Lumiere Retail Studio",
    email: "c.dupont@lumierestudio.fr",
    phone: "+33 6 12 34 56 78",
    source: "Instagram",
    sourceCampaign: "Retail_Case_Study_Story",
    status: "Payment Pending",
    priority: "High",
    value: 12500,
    assignedTo: "usr_rep_4",
    assignedAt: new Date(Date.now() - 3600000 * 48).toISOString(),
    tags: ["E-Commerce", "Annual Pre-Pay"],
    notes: [
      {
        id: "note_4",
        authorId: "usr_rep_4",
        authorName: "Elena Rostova",
        text: "Invoice dispatched. Finance team approved payment release for tomorrow morning.",
        timestamp: new Date(Date.now() - 3600000 * 4).toISOString()
      }
    ],
    callsCount: 4,
    lastContactedAt: new Date(Date.now() - 3600000 * 4).toISOString(),
    createdAt: new Date(Date.now() - 3600000 * 52).toISOString(),
    updatedAt: new Date(Date.now() - 3600000 * 4).toISOString()
  },
  {
    id: "lead_105",
    name: "Michael Chang",
    company: "NextGen Robotics",
    email: "mchang@nextgenrobotics.io",
    phone: "+1 (408) 789-0144",
    source: "Google Forms",
    sourceCampaign: "Developer_Summit_Booth",
    status: "New",
    priority: "High",
    value: 45000,
    assignedTo: null,
    assignedAt: null,
    tags: ["Unassigned", "High Priority", "Tech"],
    notes: [],
    callsCount: 0,
    lastContactedAt: null,
    createdAt: new Date(Date.now() - 3600000 * 2).toISOString(),
    updatedAt: new Date(Date.now() - 3600000 * 2).toISOString()
  },
  {
    id: "lead_106",
    name: "Aisha Al-Nuaimi",
    company: "Gulf CyberShield",
    email: "aisha@cybershield.qa",
    phone: "+974 4412 8899",
    source: "API",
    sourceCampaign: "Partner_Referral_Hub",
    status: "New",
    priority: "Medium",
    value: 29000,
    assignedTo: null,
    assignedAt: null,
    tags: ["Inbound API", "Cybersecurity", "Urgent"],
    notes: [],
    callsCount: 0,
    lastContactedAt: null,
    createdAt: new Date(Date.now() - 3600000 * 1).toISOString(),
    updatedAt: new Date(Date.now() - 3600000 * 1).toISOString()
  },
  {
    id: "lead_107",
    name: "Brian O'Connor",
    company: "FastFleet Logistics",
    email: "brian@fastfleet.com",
    phone: "+1 (312) 555-0199",
    source: "Excel Upload",
    sourceCampaign: "TradeShow_Chicago_2026",
    status: "Closed Won",
    priority: "High",
    value: 52000,
    assignedTo: "usr_rep_1",
    assignedAt: new Date(Date.now() - 3600000 * 72).toISOString(),
    tags: ["Enterprise Deal", "Won", "Multi-Year"],
    notes: [
      {
        id: "note_5",
        authorId: "usr_rep_1",
        authorName: "Alex Morgan",
        text: "Contract signed! $52,000 ARR with 3-year term commitment. Onboarding scheduled with customer success.",
        timestamp: new Date(Date.now() - 3600000 * 12).toISOString()
      }
    ],
    callsCount: 5,
    lastContactedAt: new Date(Date.now() - 3600000 * 12).toISOString(),
    createdAt: new Date(Date.now() - 3600000 * 80).toISOString(),
    updatedAt: new Date(Date.now() - 3600000 * 12).toISOString()
  },
  {
    id: "lead_108",
    name: "Gabriela Silva",
    company: "EcoPack Solutions",
    email: "gsilva@ecopack.br",
    phone: "+55 11 98765-4321",
    source: "QR Code",
    sourceCampaign: "EcoExpo_Flyer_Scan",
    status: "Busy",
    priority: "Low",
    value: 8500,
    assignedTo: "usr_rep_2",
    assignedAt: new Date(Date.now() - 3600000 * 10).toISOString(),
    tags: ["Packaging", "Follow-up Needed"],
    notes: [
      {
        id: "note_6",
        authorId: "usr_rep_2",
        authorName: "Priya Sharma",
        text: "Called client. Line busy. Scheduled automated WhatsApp callback reminder for 4:00 PM.",
        timestamp: new Date(Date.now() - 3600000 * 3).toISOString()
      }
    ],
    callsCount: 2,
    lastContactedAt: new Date(Date.now() - 3600000 * 3).toISOString(),
    createdAt: new Date(Date.now() - 3600000 * 14).toISOString(),
    updatedAt: new Date(Date.now() - 3600000 * 3).toISOString()
  }
];

export const initialActivities = [
  {
    id: "act_1",
    leadId: "lead_107",
    leadName: "Brian O'Connor (FastFleet Logistics)",
    userId: "usr_rep_1",
    userName: "Alex Morgan",
    userRole: "Sales Executive",
    actionType: "STATUS_CHANGED",
    title: "Deal Closed & Won! 🏆",
    description: "Status transitioned from 'Payment Pending' to 'Closed Won' ($52,000 ARR).",
    timestamp: new Date(Date.now() - 3600000 * 12).toISOString(),
    badgeColor: "success"
  },
  {
    id: "act_2",
    leadId: "lead_102",
    leadName: "Samantha Wright (Veritas HealthTech)",
    userId: "usr_rep_2",
    userName: "Priya Sharma",
    userRole: "Sales Executive",
    actionType: "FOLLOWUP_SCHEDULED",
    title: "Executive Demo Scheduled",
    description: "Meeting fixed for Thursday 10:00 AM with CTO and Medical Director.",
    timestamp: new Date(Date.now() - 3600000 * 8).toISOString(),
    badgeColor: "primary"
  },
  {
    id: "act_3",
    leadId: "lead_103",
    leadName: "Tariq Mansoor (Falcon Logistics)",
    userId: "usr_rep_3",
    userName: "David Chen",
    userRole: "Sales Executive",
    actionType: "WHATSAPP_SENT",
    title: "WhatsApp Proposal Dispatched",
    description: "Sent interactive product portfolio and customized fleet quotation.",
    timestamp: new Date(Date.now() - 3600000 * 6).toISOString(),
    badgeColor: "info"
  },
  {
    id: "act_4",
    leadId: "lead_101",
    leadName: "Robert Langdon (Apex Global)",
    userId: "usr_rep_1",
    userName: "Alex Morgan",
    userRole: "Sales Executive",
    actionType: "CALL_MADE",
    title: "Connected Call (12m 45s)",
    description: "Discussed CRM migration scope, budget pre-approved for $25k.",
    timestamp: new Date(Date.now() - 3600000 * 18).toISOString(),
    badgeColor: "warning"
  },
  {
    id: "act_5",
    leadId: "lead_105",
    leadName: "Michael Chang (NextGen Robotics)",
    userId: "usr_admin",
    userName: "System Intake",
    userRole: "Automated Gateway",
    actionType: "LEAD_CREATED",
    title: "New Inbound Lead Ingested",
    description: "Lead captured via Google Forms (Developer Summit Booth).",
    timestamp: new Date(Date.now() - 3600000 * 2).toISOString(),
    badgeColor: "accent"
  }
];

export const initialFollowUps = [
  {
    id: "flw_1",
    leadId: "lead_102",
    leadName: "Samantha Wright",
    company: "Veritas HealthTech",
    userId: "usr_rep_2",
    userName: "Priya Sharma",
    scheduledDate: new Date(Date.now() + 86400000).toISOString().split('T')[0],
    scheduledTime: "10:00 AM",
    type: "Demo Meeting",
    notes: "Executive presentation with CTO",
    status: "Pending"
  },
  {
    id: "flw_2",
    leadId: "lead_108",
    leadName: "Gabriela Silva",
    company: "EcoPack Solutions",
    userId: "usr_rep_2",
    userName: "Priya Sharma",
    scheduledDate: new Date().toISOString().split('T')[0],
    scheduledTime: "04:00 PM",
    type: "Phone Callback",
    notes: "Second attempt after busy line response",
    status: "Pending"
  },
  {
    id: "flw_3",
    leadId: "lead_104",
    leadName: "Chloe Dupont",
    company: "Lumiere Retail Studio",
    userId: "usr_rep_4",
    userName: "Elena Rostova",
    scheduledDate: new Date().toISOString().split('T')[0],
    scheduledTime: "11:30 AM",
    type: "Payment Verification",
    notes: "Check wire confirmation and activate license keys",
    status: "Pending"
  }
];

export const initialTeams = [
  {
    id: "team_alpha_01",
    teamName: "North America Team Alpha",
    teamLeader: "usr_tl_1",
    leaderName: "Marcus Vance",
    members: ["usr_rep_1", "usr_rep_2", "usr_rep_3", "usr_rep_4"],
    region: "North America",
    targetRevenue: 250000,
    currentRevenue: 135000,
    createdAt: new Date(Date.now() - 3600000 * 24 * 60).toISOString()
  },
  {
    id: "team_emea_02",
    teamName: "EMEA Enterprise Squad",
    teamLeader: "usr_admin",
    leaderName: "Sarah Jenkins",
    members: ["usr_rep_3", "usr_rep_4"],
    region: "Europe & Middle East",
    targetRevenue: 180000,
    currentRevenue: 98000,
    createdAt: new Date(Date.now() - 3600000 * 24 * 30).toISOString()
  }
];

export const initialNotifications = [
  {
    id: "notif_1",
    userId: "usr_rep_1",
    title: "Deal Closed Won! 🏆",
    message: "Brian O'Connor from FastFleet Logistics was marked as Closed Won ($52,000).",
    isRead: false,
    createdAt: new Date(Date.now() - 3600000 * 12).toISOString()
  },
  {
    id: "notif_2",
    userId: "usr_rep_2",
    title: "Upcoming Demo Reminder",
    message: "Meeting scheduled tomorrow at 10:00 AM with Veritas HealthTech.",
    isRead: false,
    createdAt: new Date(Date.now() - 3600000 * 6).toISOString()
  },
  {
    id: "notif_3",
    userId: "usr_admin",
    title: "Inbound Lead Spike Alert",
    message: "5 new leads captured from Facebook and Google Ads campaigns.",
    isRead: true,
    createdAt: new Date(Date.now() - 3600000 * 24).toISOString()
  }
];

