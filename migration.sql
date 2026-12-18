-- CreateTable
CREATE TABLE "Setting" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    CONSTRAINT "Setting_pkey" PRIMARY KEY ("key")
);

CREATE TABLE "Counter" (
    "key" TEXT NOT NULL,
    "last" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "Counter_pkey" PRIMARY KEY ("key")
);

CREATE TABLE "ModuleSwitch" (
    "key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "ModuleSwitch_pkey" PRIMARY KEY ("key")
);

CREATE TABLE "FileBlob" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FileBlob_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "displayId" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "passwordHash" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "roleKey" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "mustChangePw" BOOLEAN NOT NULL DEFAULT true,
    "extra" JSONB,
    "unionId" TEXT,
    "branchId" TEXT,
    "memberId" TEXT,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StaffGrant" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "level" TEXT NOT NULL DEFAULT 'read',
    CONSTRAINT "StaffGrant_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Union" (
    "id" TEXT NOT NULL,
    "regNo" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shortName" TEXT,
    "sector" TEXT,
    "certificateNo" TEXT,
    "president" TEXT,
    "generalSecretary" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "state" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "affiliatedAt" TIMESTAMP(3),
    "percentOverride" DECIMAL(5,2),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Union_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Employer" (
    "id" TEXT NOT NULL,
    "regNo" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sector" TEXT,
    "ownership" TEXT,
    "address" TEXT,
    "lga" TEXT,
    "contactPerson" TEXT,
    "phone" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Employer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Branch" (
    "id" TEXT NOT NULL,
    "regNo" TEXT NOT NULL,
    "unionId" TEXT NOT NULL,
    "employerId" TEXT,
    "name" TEXT NOT NULL,
    "state" TEXT,
    "lga" TEXT,
    "chairperson" TEXT,
    "secretary" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Branch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Member" (
    "id" TEXT NOT NULL,
    "regNo" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "photoId" TEXT,
    "gender" TEXT,
    "dateOfBirth" DATE,
    "maritalStatus" TEXT,
    "unionId" TEXT NOT NULL,
    "branchId" TEXT,
    "employerId" TEXT,
    "jobTitle" TEXT,
    "gradeLevel" TEXT,
    "staffNo" TEXT,
    "state" TEXT,
    "lga" TEXT,
    "nin" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "dateJoined" DATE,
    "status" TEXT NOT NULL DEFAULT 'active',
    "checkoff" BOOLEAN NOT NULL DEFAULT true,
    "monthlyDues" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "nextOfKinName" TEXT,
    "nextOfKinPhone" TEXT,
    "nextOfKinRelation" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Member_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DuesPayment" (
    "id" TEXT NOT NULL,
    "regNo" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "unionId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "method" TEXT,
    "source" TEXT NOT NULL DEFAULT 'direct',
    "paidOn" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DuesPayment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Remittance" (
    "id" TEXT NOT NULL,
    "regNo" TEXT NOT NULL,
    "unionId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "membersCount" INTEGER NOT NULL,
    "totalDues" DECIMAL(14,2) NOT NULL,
    "percent" DECIMAL(5,2) NOT NULL,
    "amountDue" DECIMAL(14,2) NOT NULL,
    "amountPaid" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "reference" TEXT,
    "paidOn" DATE,
    "recordedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Remittance_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Transaction" (
    "id" TEXT NOT NULL,
    "regNo" TEXT NOT NULL,
    "txnType" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "txnDate" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "payee" TEXT,
    "unionId" TEXT,
    "reference" TEXT,
    "description" TEXT,
    "recordedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Transaction_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Dispute" (
    "id" TEXT NOT NULL,
    "regNo" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'individual',
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "memberId" TEXT,
    "unionId" TEXT,
    "branchId" TEXT,
    "employerId" TEXT,
    "stage" TEXT NOT NULL DEFAULT 'reported',
    "status" TEXT NOT NULL DEFAULT 'open',
    "priority" TEXT NOT NULL DEFAULT 'normal',
    "confidential" BOOLEAN NOT NULL DEFAULT false,
    "assignedToId" TEXT,
    "reportedById" TEXT,
    "outcome" TEXT,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    CONSTRAINT "Dispute_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DisputeNote" (
    "id" TEXT NOT NULL,
    "disputeId" TEXT NOT NULL,
    "authorId" TEXT,
    "note" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DisputeNote_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Negotiation" (
    "id" TEXT NOT NULL,
    "regNo" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "unionId" TEXT,
    "employerId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'demands',
    "demands" TEXT,
    "startedAt" DATE,
    "agreedAt" DATE,
    "outcome" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Negotiation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "NegotiationSession" (
    "id" TEXT NOT NULL,
    "negotiationId" TEXT NOT NULL,
    "heldOn" DATE NOT NULL,
    "venue" TEXT,
    "notes" TEXT,
    "outcome" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NegotiationSession_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "IndustrialAction" (
    "id" TEXT NOT NULL,
    "regNo" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "actionType" TEXT NOT NULL,
    "reason" TEXT,
    "unionId" TEXT,
    "employerId" TEXT,
    "ultimatumDate" DATE,
    "status" TEXT NOT NULL DEFAULT 'proposed',
    "ballotYes" INTEGER,
    "ballotNo" INTEGER,
    "ballotAbstain" INTEGER,
    "presidentApprovedById" TEXT,
    "presidentApprovedAt" TIMESTAMP(3),
    "secretaryApprovedById" TEXT,
    "secretaryApprovedAt" TIMESTAMP(3),
    "startDate" DATE,
    "endDate" DATE,
    "complianceNotes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "IndustrialAction_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Welfare" (
    "id" TEXT NOT NULL,
    "regNo" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "unionId" TEXT,
    "kind" TEXT NOT NULL,
    "amount" DECIMAL(14,2),
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'requested',
    "requestedById" TEXT,
    "approvedById" TEXT,
    "paidById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Welfare_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Meeting" (
    "id" TEXT NOT NULL,
    "regNo" TEXT NOT NULL,
    "meetingType" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "unionId" TEXT,
    "heldOn" TIMESTAMP(3) NOT NULL,
    "venue" TEXT,
    "agenda" TEXT,
    "minutes" TEXT,
    "attendance" JSONB,
    "resolutions" JSONB,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Meeting_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Activity" (
    "id" TEXT NOT NULL,
    "regNo" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "unionId" TEXT,
    "heldOn" TIMESTAMP(3) NOT NULL,
    "venue" TEXT,
    "attendees" INTEGER,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'planned',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Activity_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Circular" (
    "id" TEXT NOT NULL,
    "regNo" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "audience" TEXT NOT NULL DEFAULT 'all',
    "unionId" TEXT,
    "published" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Circular_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ChatMessage" (
    "id" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ChatGroup" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChatGroup_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ChatGroupMember" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    CONSTRAINT "ChatGroupMember_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ChatGroupMessage" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChatGroupMessage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Document" (
    "id" TEXT NOT NULL,
    "regNo" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT,
    "fileId" TEXT,
    "unionId" TEXT,
    "memberId" TEXT,
    "confidential" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT,
    "entityId" TEXT,
    "detail" JSONB,
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ApiKey" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "revoked" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ApiKey_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_displayId_key" ON "User"("displayId");
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");
CREATE UNIQUE INDEX "User_memberId_key" ON "User"("memberId");
CREATE INDEX "User_roleKey_idx" ON "User"("roleKey");
CREATE UNIQUE INDEX "StaffGrant_userId_module_key" ON "StaffGrant"("userId", "module");
CREATE UNIQUE INDEX "Union_regNo_key" ON "Union"("regNo");
CREATE UNIQUE INDEX "Union_name_key" ON "Union"("name");
CREATE UNIQUE INDEX "Employer_regNo_key" ON "Employer"("regNo");
CREATE UNIQUE INDEX "Branch_regNo_key" ON "Branch"("regNo");
CREATE INDEX "Branch_unionId_idx" ON "Branch"("unionId");
CREATE UNIQUE INDEX "Member_regNo_key" ON "Member"("regNo");
CREATE INDEX "Member_unionId_idx" ON "Member"("unionId");
CREATE INDEX "Member_branchId_idx" ON "Member"("branchId");
CREATE UNIQUE INDEX "DuesPayment_regNo_key" ON "DuesPayment"("regNo");
CREATE UNIQUE INDEX "DuesPayment_memberId_period_key" ON "DuesPayment"("memberId", "period");
CREATE INDEX "DuesPayment_unionId_period_idx" ON "DuesPayment"("unionId", "period");
CREATE UNIQUE INDEX "Remittance_regNo_key" ON "Remittance"("regNo");
CREATE UNIQUE INDEX "Remittance_unionId_period_key" ON "Remittance"("unionId", "period");
CREATE UNIQUE INDEX "Transaction_regNo_key" ON "Transaction"("regNo");
CREATE UNIQUE INDEX "Dispute_regNo_key" ON "Dispute"("regNo");
CREATE INDEX "Dispute_unionId_idx" ON "Dispute"("unionId");
CREATE UNIQUE INDEX "Negotiation_regNo_key" ON "Negotiation"("regNo");
CREATE UNIQUE INDEX "IndustrialAction_regNo_key" ON "IndustrialAction"("regNo");
CREATE UNIQUE INDEX "Welfare_regNo_key" ON "Welfare"("regNo");
CREATE INDEX "Welfare_memberId_idx" ON "Welfare"("memberId");
CREATE UNIQUE INDEX "Meeting_regNo_key" ON "Meeting"("regNo");
CREATE UNIQUE INDEX "Activity_regNo_key" ON "Activity"("regNo");
CREATE UNIQUE INDEX "Circular_regNo_key" ON "Circular"("regNo");
CREATE INDEX "Notification_userId_read_idx" ON "Notification"("userId", "read");
CREATE INDEX "ChatMessage_toId_readAt_idx" ON "ChatMessage"("toId", "readAt");
CREATE INDEX "ChatMessage_fromId_toId_idx" ON "ChatMessage"("fromId", "toId");
CREATE UNIQUE INDEX "ChatGroupMember_groupId_userId_key" ON "ChatGroupMember"("groupId", "userId");
CREATE INDEX "ChatGroupMessage_groupId_createdAt_idx" ON "ChatGroupMessage"("groupId", "createdAt");
CREATE UNIQUE INDEX "Document_regNo_key" ON "Document"("regNo");
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");
CREATE UNIQUE INDEX "ApiKey_keyHash_key" ON "ApiKey"("keyHash");

-- AddForeignKey
ALTER TABLE "StaffGrant" ADD CONSTRAINT "StaffGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Branch" ADD CONSTRAINT "Branch_unionId_fkey" FOREIGN KEY ("unionId") REFERENCES "Union"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Branch" ADD CONSTRAINT "Branch_employerId_fkey" FOREIGN KEY ("employerId") REFERENCES "Employer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Member" ADD CONSTRAINT "Member_unionId_fkey" FOREIGN KEY ("unionId") REFERENCES "Union"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Member" ADD CONSTRAINT "Member_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Member" ADD CONSTRAINT "Member_employerId_fkey" FOREIGN KEY ("employerId") REFERENCES "Employer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DuesPayment" ADD CONSTRAINT "DuesPayment_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DisputeNote" ADD CONSTRAINT "DisputeNote_disputeId_fkey" FOREIGN KEY ("disputeId") REFERENCES "Dispute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "NegotiationSession" ADD CONSTRAINT "NegotiationSession_negotiationId_fkey" FOREIGN KEY ("negotiationId") REFERENCES "Negotiation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatGroupMember" ADD CONSTRAINT "ChatGroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ChatGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatGroupMessage" ADD CONSTRAINT "ChatGroupMessage_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ChatGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;
