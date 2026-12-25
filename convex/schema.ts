import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  // Users table - main account holders and staff members
  users: defineTable({
    email: v.string(),
    firstName: v.string(),
    lastName: v.string(),

    // Business information (for main users)
    businessName: v.optional(v.string()),
    niche: v.optional(v.string()),
    location: v.optional(v.string()),
    legalStructure: v.optional(v.string()),
    operationRange: v.optional(v.array(v.string())),
    size: v.optional(v.string()),

    // User type and relationships
    userType: v.union(v.literal("main"), v.literal("staff")),
    mainUserId: v.optional(v.id("users")), // For staff members, points to main user

    // Staff-specific fields
    accessLevel: v.optional(v.union(
      v.literal("Admin"),
      v.literal("Manager"),
      v.literal("Editor"),
      v.literal("Viewer"),
      v.literal("Investor")
    )),
    invitationStatus: v.optional(v.union(
      v.literal("pending"),
      v.literal("accepted"),
      v.literal("rejected")
    )),
    invitationToken: v.optional(v.string()),
    invitedAt: v.optional(v.number()),
    joinedDate: v.optional(v.string()),
    residency: v.optional(v.string()),

    // Compensation (for staff)
    salary: v.optional(v.number()),
    paymentFrequency: v.optional(v.string()),
    paymentDate: v.optional(v.string()),
    amsid: v.optional(v.string()),

    // Multi-business: the business an owner is working in, or the business a staff member belongs to
    activeBusinessId: v.optional(v.id("businesses")),
    businessId: v.optional(v.id("businesses")),

    // Settings and preferences
    theme: v.optional(v.union(v.literal("light"), v.literal("dark"))),
    language: v.optional(v.string()),
    agentName: v.optional(v.string()),
    agentPersonality: v.optional(v.string()),
    agentModel: v.optional(v.string()),
    billingAddress: v.optional(v.string()),
    primaryAddress: v.optional(v.string()),
    staffResidencies: v.optional(v.array(v.string())),
    seenGuides: v.optional(v.array(v.string())),

    // Onboarding state
    isFreshSignup: v.optional(v.boolean()),
    hasConnectedBank: v.optional(v.boolean()),
    completedRequirements: v.optional(v.array(v.string())),

    // Funding details
    funding: v.optional(v.object({
      round: v.string(),
      amount: v.number(),
      date: v.string(),
      source: v.string(),
      investorCount: v.number(),
    })),

    // Authentication
    otpCode: v.optional(v.string()),
    otpExpiry: v.optional(v.number()),
    otpAttempts: v.optional(v.number()),
    otpRequestedAt: v.optional(v.number()),
    // Team members who joined from an invitation can also sign in with a passcode (hashed, see lib/passcode.ts)
    passcodeHash: v.optional(v.string()),
    passcodeAttempts: v.optional(v.number()),
    passcodeLockedUntil: v.optional(v.number()),
    // false until the owner proves they control the email; undefined on older accounts
    emailVerified: v.optional(v.boolean()),
    lastLoginAt: v.optional(v.number()),
    // The Kontar account this owner signs in with ("Sign in with Kontar"). Set only by a Kontar sign-in
    // or a Connect with Kontar made while signed in, never from an email match alone.
    kontarUserId: v.optional(v.string()),
    // "kontar": made by Sign up with Kontar, so it is deleted when that Kontar account is deleted.
    // An account that existed first and was linked to Kontar later is only unlinked.
    createdVia: v.optional(v.literal("kontar")),

    // Timestamps
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_email", ["email"])
    .index("by_main_user", ["mainUserId"])
    .index("by_invitation_token", ["invitationToken"])
    .index("by_business", ["businessId"])
    .index("by_kontar_user", ["kontarUserId"]),

  // Businesses. One owner can hold several, arranged in a tree
  // (for example a holding company, its branches, and the businesses under them).
  businesses: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    kind: v.optional(v.string()), // "Holding", "Branch", "Business", "Client"
    parentId: v.optional(v.id("businesses")),
    niche: v.optional(v.string()),
    location: v.optional(v.string()),
    legalStructure: v.optional(v.string()),
    operationRange: v.optional(v.array(v.string())),
    size: v.optional(v.string()),
    funding: v.optional(v.object({
      round: v.string(),
      amount: v.number(),
      date: v.string(),
      source: v.string(),
      investorCount: v.number(),
    })),
    hasConnectedBank: v.optional(v.boolean()),
    staffResidencies: v.optional(v.array(v.string())),
    // ISO 4217 code amounts are shown in. Unset: taken from Kontar or guessed from the location.
    currency: v.optional(v.string()),
    // Connected Kontar business: its records are kept in sync from Kontar and edited there.
    source: v.optional(v.literal("kontar")),
    // Kontar's platform-wide figures, linked by the platform owner only (convex/kontar.ts).
    kontarPlatformFeed: v.optional(v.boolean()),
    // Vantar HQ already receives these figures straight from Kontar, so AMSquare must not report them again.
    reportedToHqElsewhere: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_parent", ["parentId"]),

  // Login sessions. Only a SHA-256 hash of the token is stored.
  sessions: defineTable({
    tokenHash: v.string(),
    userId: v.id("users"),
    expiresAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_token_hash", ["tokenHash"])
    .index("by_user", ["userId"]),

  // Products and Services
  services: defineTable({
    userId: v.id("users"), // Owner of this product/service
    type: v.union(v.literal("Service"), v.literal("Product")),
    name: v.string(),
    description: v.string(),
    price: v.optional(v.number()),
    frequency: v.optional(v.string()),
    status: v.union(v.literal("Active"), v.literal("Archived"), v.literal("Draft")),

    // Plans for products
    plans: v.optional(v.array(v.object({
      id: v.string(),
      name: v.string(),
      price: v.number(),
      billingPeriod: v.string(),
      paymentMethods: v.array(v.string()),
      supportedCountries: v.array(v.string()),
      platforms: v.array(v.string()),
    }))),

    businessId: v.optional(v.id("businesses")),
    // Rows synced from Kontar carry Kontar's id; they are edited in Kontar, not here.
    source: v.optional(v.literal("kontar")),
    externalId: v.optional(v.string()),

    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_business", ["businessId"])
    .index("by_business_and_external", ["businessId", "externalId"])
    .index("by_user_and_status", ["userId", "status"]),

  // Discount codes
  discounts: defineTable({
    userId: v.id("users"),
    serviceId: v.optional(v.id("services")), // Optional: link to specific product
    name: v.string(),
    code: v.string(),
    value: v.number(),
    type: v.union(v.literal("Percentage"), v.literal("Fixed")),
    status: v.union(v.literal("Active"), v.literal("Expired")),

    businessId: v.optional(v.id("businesses")),

    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_business", ["businessId"])
    .index("by_service", ["serviceId"])
    .index("by_code", ["code"]),

  // Invoices
  invoices: defineTable({
    userId: v.id("users"),
    invoiceNumber: v.string(),
    title: v.string(),
    description: v.string(),

    // Client information
    clientName: v.string(),
    clientEmail: v.string(),

    // Service/product details
    serviceName: v.string(),
    serviceId: v.optional(v.id("services")),
    quantity: v.number(),
    unitPrice: v.number(),
    billingFrequency: v.string(),
    amount: v.number(),

    // Payment details
    dueDate: v.string(),
    paymentLink: v.string(),
    status: v.union(v.literal("Draft"), v.literal("Sent"), v.literal("Paid")),

    // Email tracking
    sentViaEmail: v.optional(v.boolean()),
    sentAt: v.optional(v.number()),

    businessId: v.optional(v.id("businesses")),

    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_business", ["businessId"])
    .index("by_status", ["status"])
    .index("by_user_and_status", ["userId", "status"]),

  // Email connections (Gmail/Outlook)
  emailConnections: defineTable({
    userId: v.id("users"),
    provider: v.union(v.literal("gmail"), v.literal("outlook")),
    email: v.string(),

    // OAuth tokens (encrypted in production)
    accessToken: v.string(),
    refreshToken: v.optional(v.string()),
    tokenExpiry: v.optional(v.number()),

    // Connection status
    isActive: v.boolean(),
    lastSyncedAt: v.optional(v.number()),

    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_and_provider", ["userId", "provider"]),

  // Transactions
  transactions: defineTable({
    userId: v.id("users"),
    date: v.string(),
    description: v.string(),
    category: v.string(),
    amount: v.number(),
    status: v.string(),
    type: v.union(v.literal("debit"), v.literal("credit")),
    isRecurring: v.optional(v.boolean()),
    merchant: v.optional(v.string()),
    paymentMethod: v.optional(v.string()),
    notes: v.optional(v.string()),
    serviceId: v.optional(v.id("services")),
    location: v.optional(v.string()),

    businessId: v.optional(v.id("businesses")),
    source: v.optional(v.literal("kontar")),
    externalId: v.optional(v.string()),

    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_and_date", ["userId", "date"])
    .index("by_business_and_date", ["businessId", "date"])
    .index("by_business_and_external", ["businessId", "externalId"]),

  // Clients of a business. Kontar's customers arrive here when a Kontar business is connected.
  clients: defineTable({
    userId: v.id("users"),
    businessId: v.id("businesses"),
    name: v.string(),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    platform: v.optional(v.string()),
    source: v.optional(v.literal("kontar")),
    externalId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_business", ["businessId"])
    .index("by_business_and_external", ["businessId", "externalId"]),

  // One row per AMSquare business connected to a Kontar business (Connect with Kontar).
  // The Kontar token is stored encrypted with KONTAR_TOKEN_KEY and never leaves the server.
  kontarConnections: defineTable({
    ownerId: v.id("users"),
    businessId: v.id("businesses"),
    kontarConnectionId: v.string(),
    kontarBusinessId: v.string(),
    tokenCiphertext: v.string(),
    status: v.union(v.literal("active"), v.literal("revoked")),
    plan: v.optional(v.string()),
    currency: v.optional(v.string()),
    cursor: v.optional(v.string()),
    lastSyncedAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
    syncScheduledAt: v.optional(v.number()),
    // Kontar's own analytics (week / month / year), as Kontar computes them.
    analytics: v.optional(v.any()),
    // Store link visitors, conversion rate and drop-off by stage (week / month / year), from Kontar.
    storefront: v.optional(v.any()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_business", ["businessId"])
    .index("by_kontar_connection", ["kontarConnectionId"])
    .index("by_status", ["status"]),

  // A Connect with Kontar request in flight: the state (hashed) and the PKCE verifier, valid 10 minutes.
  // purpose "signin" is Sign in / Sign up with Kontar, made before anyone is signed in, so it has no owner.
  kontarAuthRequests: defineTable({
    ownerId: v.optional(v.id("users")),
    purpose: v.optional(v.literal("signin")),
    // Started from "Sign up with Kontar" (terms accepted): may create a new account. "Sign in" may not.
    allowSignup: v.optional(v.boolean()),
    stateHash: v.string(),
    verifier: v.string(),
    expiresAt: v.number(),
  })
    .index("by_state_hash", ["stateHash"])
    .index("by_expires", ["expiresAt"]),

  // Sign in with Kontar found an AMSquare account with the same email that isn't linked to Kontar yet.
  // The link waits here until the person enters the code emailed to that account, which proves the
  // AMSquare account is theirs. Only a hash of the browser's link token is kept; valid 15 minutes.
  kontarPendingLinks: defineTable({
    userId: v.id("users"),
    linkTokenHash: v.string(),
    kontarUserId: v.string(),
    kontarConnectionId: v.string(),
    kontarBusinessId: v.string(),
    tokenCiphertext: v.string(),
    name: v.string(),
    plan: v.optional(v.string()),
    currency: v.optional(v.string()),
    expiresAt: v.number(),
  })
    .index("by_link_token_hash", ["linkTokenHash"])
    .index("by_user", ["userId"])
    .index("by_expires", ["expiresAt"]),

  // Kontar's platform-wide figures for the platform owner's Kontar business (one row per business).
  kontarPlatformFeeds: defineTable({
    businessId: v.id("businesses"),
    data: v.any(),
    fetchedAt: v.number(),
    lastError: v.optional(v.string()),
  }).index("by_business", ["businessId"]),

  // Notifications
  notifications: defineTable({
    userId: v.id("users"),
    title: v.string(),
    description: v.string(),
    type: v.string(),
    time: v.string(),
    read: v.boolean(),
    actionLabel: v.optional(v.string()),

    businessId: v.optional(v.id("businesses")),

    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_and_read", ["userId", "read"])
    .index("by_business", ["businessId"])
    .index("by_business_and_read", ["businessId", "read"]),

  // Automation Rules
  automations: defineTable({
    userId: v.id("users"),
    name: v.string(),
    description: v.string(),
    type: v.string(), // e.g., "Treasury", "Tax", "Invoicing"
    isActive: v.boolean(),
    config: v.any(), // Flexible configuration object

    businessId: v.optional(v.id("businesses")),

    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_business", ["businessId"]),

  // Conversations with Ralph, the financial agent. Each belongs to one person in one business,
  // so they follow the account to any device and never leak between businesses or teammates.
  agentChats: defineTable({
    userId: v.id("users"),
    businessId: v.id("businesses"),
    title: v.string(),
    preview: v.string(),
    messages: v.array(v.object({
      id: v.string(),
      role: v.union(v.literal("user"), v.literal("model")),
      text: v.string(),
      timestamp: v.number(),
      senderName: v.optional(v.string()),
      senderRole: v.optional(v.string()),
      attachmentCount: v.optional(v.number()),
    })),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_user_business_updated", ["userId", "businessId", "updatedAt"]),
});
