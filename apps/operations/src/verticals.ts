import { randomBytes } from "node:crypto";
import type { Pool } from "@civitas/db";
import { SYSTEM_ACTOR_ID, withTenantTransaction } from "@civitas/db";
import type {
  Association,
  CemeteryPlotSearchResult,
  CommerceListing,
  CreateAssociationRequest,
  CreateCemeteryPlotRequest,
  CreateCommerceListingRequest,
  CreateCultureBookingRequest,
  CreateCultureSpaceRequest,
  CreateEducationEnrolmentRequest,
  CreateEducationMealRequest,
  CreateGrantApplicationRequest,
  CreateHealthCampaignRequest,
  CreateHousingApplicationRequest,
  CreateHousingPropertyRequest,
  CreateInvestorInterestRequest,
  CreateLibraryBookRequest,
  CreatePharmacyDutyRequest,
  CreateSocialCaseRequest,
  CreateStallLicenceRequest,
  CreateTourismRouteRequest,
  CultureBookingCreated,
  CultureSpace,
  EducationEnrolmentCreated,
  EducationMeal,
  GrantApplicationCreated,
  HealthCampaign,
  HousingApplicationCreated,
  HousingProperty,
  LibraryBook,
  PharmacyDuty,
  SocialCaseCreated,
  SocialCaseStatus,
  StallLicenceCreated,
  TourismRoute,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import {
  BadRequestError,
  ConflictError,
  decryptField,
  encryptField,
  NotFoundError,
  ServiceUnavailableError,
} from "@civitas/service-kit";

function scope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}
function publicScope(tenantId: string) {
  return { tenantId, actorId: SYSTEM_ACTOR_ID };
}
function code(prefix: string): string {
  return `${prefix}-${randomBytes(4).toString("hex").toUpperCase()}`;
}
function requireKey(keyBase64: string): string {
  if (!keyBase64) {
    throw new ServiceUnavailableError(
      "Sensitive registers require FIELD_ENCRYPTION_KEY_BASE64 on this deployment",
    );
  }
  return keyBase64;
}
const dateStr = (d: Date) => d.toISOString().slice(0, 10);

// ─── Social cases ────────────────────────────────────────────────────────────

export async function createSocialCase(
  pool: Pool,
  tenantId: string,
  input: CreateSocialCaseRequest,
  keyBase64: string,
): Promise<SocialCaseCreated> {
  const key = requireKey(keyBase64);
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      status: SocialCaseStatus;
      created_at: Date;
    }>(
      `INSERT INTO social_cases
         (tenant_id, code, beneficiary_name, contact_email, household_size, parish, benefit_type, description_enc)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id, code, status, created_at`,
      [
        tenantId,
        code("SOC"),
        input.beneficiaryName,
        input.contactEmail,
        input.householdSize,
        input.parish,
        input.benefitType,
        encryptField(input.description, key),
      ],
    );
    const row = result.rows[0]!;
    return {
      id: row.id,
      code: row.code,
      status: row.status,
      createdAt: row.created_at.toISOString(),
    };
  });
}

export interface StaffSocialCase {
  id: string;
  code: string;
  beneficiaryName: string;
  contactEmail: string;
  householdSize: number;
  parish: string;
  benefitType: string;
  description: string;
  legalBasis: string;
  assignedUnit: string | null;
  status: SocialCaseStatus;
}

export async function listSocialCases(
  pool: Pool,
  context: TenantContext,
  keyBase64: string,
): Promise<StaffSocialCase[]> {
  const key = requireKey(keyBase64);
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      beneficiary_name: string;
      contact_email: string;
      household_size: number;
      parish: string;
      benefit_type: string;
      description_enc: string;
      legal_basis: string;
      assigned_unit: string | null;
      status: SocialCaseStatus;
    }>(
      `SELECT id, code, beneficiary_name, contact_email, household_size, parish,
              benefit_type, description_enc, legal_basis, assigned_unit, status
         FROM social_cases WHERE tenant_id = $1
        ORDER BY created_at DESC, id DESC LIMIT 200`,
      [context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      code: row.code,
      beneficiaryName: row.beneficiary_name,
      contactEmail: row.contact_email,
      householdSize: row.household_size,
      parish: row.parish,
      benefitType: row.benefit_type,
      description: decryptField(row.description_enc, key),
      legalBasis: row.legal_basis,
      assignedUnit: row.assigned_unit,
      status: row.status,
    }));
  });
}

export async function transitionSocialCase(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: { status: SocialCaseStatus; assignedUnit?: string },
): Promise<{ id: string; status: SocialCaseStatus }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{ id: string; status: SocialCaseStatus }>(
      `UPDATE social_cases
          SET status = $3, assigned_unit = COALESCE($4, assigned_unit),
              version = version + 1, updated_at = now()
        WHERE tenant_id = $1 AND id = $2
        RETURNING id, status`,
      [context.tenantId, id, input.status, input.assignedUnit ?? null],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Social case not found");
    return row;
  });
}

// ─── Housing ─────────────────────────────────────────────────────────────────

export async function createHousingProperty(
  pool: Pool,
  context: TenantContext,
  input: CreateHousingPropertyRequest,
): Promise<HousingProperty> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    try {
      const result = await client.query<{
        id: string;
        reference: string;
        typology: string;
        parish: string;
        address: string;
        monthly_rent_cents: string;
        status: HousingProperty["status"];
        notes: string | null;
      }>(
        `INSERT INTO housing_properties
           (tenant_id, reference, typology, parish, address, monthly_rent_cents, notes, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING id, reference, typology, parish, address, monthly_rent_cents, status, notes`,
        [
          context.tenantId,
          input.reference,
          input.typology,
          input.parish,
          input.address,
          input.monthlyRentCents,
          input.notes ?? null,
          context.userId,
        ],
      );
      const row = result.rows[0]!;
      return {
        id: row.id,
        reference: row.reference,
        typology: row.typology,
        parish: row.parish,
        address: row.address,
        monthlyRentCents: Number(row.monthly_rent_cents),
        status: row.status,
        notes: row.notes,
      };
    } catch (error) {
      if ((error as { code?: string }).code === "23505") {
        throw new ConflictError("A property with this reference already exists");
      }
      throw error;
    }
  });
}

export async function listAvailableHousing(
  pool: Pool,
  tenantId: string,
): Promise<HousingProperty[]> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      id: string;
      reference: string;
      typology: string;
      parish: string;
      address: string;
      monthly_rent_cents: string;
      status: HousingProperty["status"];
      notes: string | null;
    }>(
      `SELECT id, reference, typology, parish, address, monthly_rent_cents, status, notes
         FROM housing_properties
        WHERE tenant_id = $1 AND status = 'available'
        ORDER BY parish, reference LIMIT 200`,
      [tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      reference: row.reference,
      typology: row.typology,
      parish: row.parish,
      address: row.address,
      monthlyRentCents: Number(row.monthly_rent_cents),
      status: row.status,
      notes: row.notes,
    }));
  });
}

export async function createHousingApplication(
  pool: Pool,
  tenantId: string,
  input: CreateHousingApplicationRequest,
): Promise<HousingApplicationCreated> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      status: string;
      created_at: Date;
    }>(
      `INSERT INTO housing_applications
         (tenant_id, code, applicant_name, email, household_size, monthly_income_cents, desired_typology, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id, code, status, created_at`,
      [
        tenantId,
        code("HAB"),
        input.applicantName,
        input.email,
        input.householdSize,
        input.monthlyIncomeCents,
        input.desiredTypology,
        input.notes ?? null,
      ],
    );
    const row = result.rows[0]!;
    return {
      id: row.id,
      code: row.code,
      status: row.status,
      createdAt: row.created_at.toISOString(),
    };
  });
}

export interface StaffHousingApplication {
  id: string;
  code: string;
  applicantName: string;
  email: string;
  householdSize: number;
  monthlyIncomeCents: number;
  desiredTypology: string;
  status: string;
  propertyId: string | null;
}

export async function listHousingApplicationsOrdered(
  pool: Pool,
  context: TenantContext,
): Promise<StaffHousingApplication[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      applicant_name: string;
      email: string;
      household_size: number;
      monthly_income_cents: string;
      desired_typology: string;
      status: string;
      property_id: string | null;
    }>(
      `SELECT id, code, applicant_name, email, household_size, monthly_income_cents,
              desired_typology, status, property_id
         FROM housing_applications
        WHERE tenant_id = $1
        ORDER BY monthly_income_cents ASC, created_at ASC, id ASC LIMIT 500`,
      [context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      code: row.code,
      applicantName: row.applicant_name,
      email: row.email,
      householdSize: row.household_size,
      monthlyIncomeCents: Number(row.monthly_income_cents),
      desiredTypology: row.desired_typology,
      status: row.status,
      propertyId: row.property_id,
    }));
  });
}

export async function transitionHousingApplication(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: { status: "waiting" | "approved" | "rejected" | "housed"; propertyId?: string },
): Promise<StaffHousingApplication> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    if (input.propertyId) {
      const found = await client.query(
        `SELECT id FROM housing_properties WHERE tenant_id = $1 AND id = $2`,
        [context.tenantId, input.propertyId],
      );
      if (!found.rows[0]) throw new NotFoundError("Property not found");
    }
    const result = await client.query<{
      id: string;
      code: string;
      applicant_name: string;
      email: string;
      household_size: number;
      monthly_income_cents: string;
      desired_typology: string;
      status: string;
      property_id: string | null;
    }>(
      `UPDATE housing_applications
          SET status = $3, property_id = COALESCE($4::uuid, property_id),
              version = version + 1, updated_at = now()
        WHERE tenant_id = $1 AND id = $2
        RETURNING id, code, applicant_name, email, household_size, monthly_income_cents,
                  desired_typology, status, property_id`,
      [context.tenantId, id, input.status, input.propertyId ?? null],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Application not found");
    return {
      id: row.id,
      code: row.code,
      applicantName: row.applicant_name,
      email: row.email,
      householdSize: row.household_size,
      monthlyIncomeCents: Number(row.monthly_income_cents),
      desiredTypology: row.desired_typology,
      status: row.status,
      propertyId: row.property_id,
    };
  });
}

// ─── Education ───────────────────────────────────────────────────────────────

export async function createEducationEnrolment(
  pool: Pool,
  tenantId: string,
  input: CreateEducationEnrolmentRequest,
): Promise<EducationEnrolmentCreated> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{ id: string; code: string; status: string }>(
      `INSERT INTO education_enrolments
         (tenant_id, code, child_name, guardian_name, guardian_email, school, level, meal_plan, transport, allergies, activity_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING id, code, status`,
      [
        tenantId,
        code("EDU"),
        input.childName,
        input.guardianName,
        input.guardianEmail,
        input.school,
        input.level,
        input.mealPlan,
        input.transport,
        input.allergies ?? null,
        input.activityName ?? null,
      ],
    );
    const row = result.rows[0]!;
    return { id: row.id, code: row.code, status: row.status };
  });
}

export async function createEducationMeal(
  pool: Pool,
  context: TenantContext,
  input: CreateEducationMealRequest,
): Promise<EducationMeal> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    try {
      const result = await client.query<{
        id: string;
        school: string;
        meal_date: Date;
        menu_text: string;
        allergen_notes: string | null;
      }>(
        `INSERT INTO education_meals (tenant_id, school, meal_date, menu_text, allergen_notes, created_by)
         VALUES ($1,$2,$3,$4,$5,$6)
         RETURNING id, school, meal_date, menu_text, allergen_notes`,
        [
          context.tenantId,
          input.school,
          input.mealDate,
          input.menuText,
          input.allergenNotes ?? null,
          context.userId,
        ],
      );
      const row = result.rows[0]!;
      return {
        id: row.id,
        school: row.school,
        mealDate: dateStr(row.meal_date),
        menuText: row.menu_text,
        allergenNotes: row.allergen_notes,
      };
    } catch (error) {
      if ((error as { code?: string }).code === "23505") {
        throw new ConflictError("A meal already exists for this school and date");
      }
      throw error;
    }
  });
}

export async function listEducationMeals(
  pool: Pool,
  tenantId: string,
  from?: string,
  to?: string,
): Promise<EducationMeal[]> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      id: string;
      school: string;
      meal_date: Date;
      menu_text: string;
      allergen_notes: string | null;
    }>(
      `SELECT id, school, meal_date, menu_text, allergen_notes
         FROM education_meals
        WHERE tenant_id = $1
          AND ($2::date IS NULL OR meal_date >= $2::date)
          AND ($3::date IS NULL OR meal_date <= $3::date)
        ORDER BY meal_date DESC, school LIMIT 200`,
      [tenantId, from ?? null, to ?? null],
    );
    return result.rows.map((row) => ({
      id: row.id,
      school: row.school,
      mealDate: dateStr(row.meal_date),
      menuText: row.menu_text,
      allergenNotes: row.allergen_notes,
    }));
  });
}

// ─── Culture ─────────────────────────────────────────────────────────────────

export async function createCultureSpace(
  pool: Pool,
  context: TenantContext,
  input: CreateCultureSpaceRequest,
): Promise<CultureSpace> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      name: string;
      kind: string;
      capacity: number;
      location: string;
      active: boolean;
    }>(
      `INSERT INTO culture_spaces (tenant_id, name, kind, capacity, location, created_by)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, name, kind, capacity, location, active`,
      [context.tenantId, input.name, input.kind, input.capacity, input.location, context.userId],
    );
    const row = result.rows[0]!;
    return {
      id: row.id,
      name: row.name,
      kind: row.kind,
      capacity: row.capacity,
      location: row.location,
      active: row.active,
    };
  });
}

export async function listCultureSpaces(pool: Pool, tenantId: string): Promise<CultureSpace[]> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      id: string;
      name: string;
      kind: string;
      capacity: number;
      location: string;
      active: boolean;
    }>(
      `SELECT id, name, kind, capacity, location, active FROM culture_spaces
        WHERE tenant_id = $1 AND active ORDER BY kind, name`,
      [tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      kind: row.kind,
      capacity: row.capacity,
      location: row.location,
      active: row.active,
    }));
  });
}

export async function createCultureBooking(
  pool: Pool,
  tenantId: string,
  input: CreateCultureBookingRequest,
): Promise<CultureBookingCreated> {
  const startsAt = new Date(input.startsAt);
  const endsAt = new Date(input.endsAt);
  if (!(endsAt > startsAt)) throw new BadRequestError("endsAt must be after startsAt");
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const space = await client.query(
      `SELECT id FROM culture_spaces WHERE tenant_id = $1 AND id = $2 AND active`,
      [tenantId, input.spaceId],
    );
    if (!space.rows[0]) throw new NotFoundError("Culture space not found");
    const clash = await client.query<{ id: string }>(
      `SELECT id FROM culture_bookings
        WHERE tenant_id = $1 AND space_id = $2 AND status IN ('requested', 'confirmed')
          AND starts_at < $4 AND ends_at > $3 LIMIT 1`,
      [tenantId, input.spaceId, startsAt.toISOString(), endsAt.toISOString()],
    );
    if (clash.rows[0]) throw new ConflictError("Space already booked for that period");
    const result = await client.query<{ id: string; code: string; status: string }>(
      `INSERT INTO culture_bookings
         (tenant_id, code, space_id, citizen_name, citizen_email, starts_at, ends_at, purpose)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id, code, status`,
      [
        tenantId,
        code("CUL"),
        input.spaceId,
        input.citizenName,
        input.citizenEmail,
        startsAt.toISOString(),
        endsAt.toISOString(),
        input.purpose,
      ],
    );
    const row = result.rows[0]!;
    return { id: row.id, code: row.code, status: row.status };
  });
}

export async function transitionCultureBooking(
  pool: Pool,
  context: TenantContext,
  id: string,
  status: "confirmed" | "cancelled" | "rejected",
): Promise<{ id: string; status: string }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{ id: string; status: string }>(
      `UPDATE culture_bookings SET status = $3, version = version + 1
        WHERE tenant_id = $1 AND id = $2 RETURNING id, status`,
      [context.tenantId, id, status],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Booking not found");
    return row;
  });
}

export async function createLibraryBook(
  pool: Pool,
  context: TenantContext,
  input: CreateLibraryBookRequest,
): Promise<LibraryBook> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      title: string;
      author: string;
      isbn: string | null;
      copies: number;
    }>(
      `INSERT INTO library_books (tenant_id, title, author, isbn, copies, created_by)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, title, author, isbn, copies`,
      [context.tenantId, input.title, input.author, input.isbn ?? null, input.copies, context.userId],
    );
    const row = result.rows[0]!;
    return { ...row, loanedOut: 0 };
  });
}

export async function listLibraryBooks(pool: Pool, tenantId: string): Promise<LibraryBook[]> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      id: string;
      title: string;
      author: string;
      isbn: string | null;
      copies: number;
      loaned_out: string;
    }>(
      `SELECT b.id, b.title, b.author, b.isbn, b.copies,
              (SELECT COUNT(*)::text FROM library_loans l
                WHERE l.tenant_id = b.tenant_id AND l.book_id = b.id AND l.returned_at IS NULL) AS loaned_out
         FROM library_books b
        WHERE b.tenant_id = $1 ORDER BY b.title LIMIT 500`,
      [tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      title: row.title,
      author: row.author,
      isbn: row.isbn,
      copies: row.copies,
      loanedOut: Number(row.loaned_out),
    }));
  });
}

export async function createLibraryLoan(
  pool: Pool,
  context: TenantContext,
  input: { bookId: string; borrowerName: string; borrowerEmail: string },
): Promise<{ id: string; dueAt: string }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const book = await client.query<{ copies: number }>(
      `SELECT copies FROM library_books WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
      [context.tenantId, input.bookId],
    );
    const copies = book.rows[0]?.copies;
    if (copies === undefined) throw new NotFoundError("Book not found");
    const loaned = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM library_loans
        WHERE tenant_id = $1 AND book_id = $2 AND returned_at IS NULL`,
      [context.tenantId, input.bookId],
    );
    if (Number(loaned.rows[0]!.count) >= copies) {
      throw new ConflictError("No copies available");
    }
    const result = await client.query<{ id: string; due_at: Date }>(
      `INSERT INTO library_loans (tenant_id, book_id, borrower_name, borrower_email, created_by)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING id, due_at`,
      [context.tenantId, input.bookId, input.borrowerName, input.borrowerEmail, context.userId],
    );
    const row = result.rows[0]!;
    return { id: row.id, dueAt: row.due_at.toISOString() };
  });
}

export async function returnLibraryLoan(
  pool: Pool,
  context: TenantContext,
  loanId: string,
): Promise<{ id: string }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{ id: string }>(
      `UPDATE library_loans SET returned_at = now()
        WHERE tenant_id = $1 AND id = $2 AND returned_at IS NULL
        RETURNING id`,
      [context.tenantId, loanId],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Loan not found");
    return row;
  });
}

// ─── Associations ────────────────────────────────────────────────────────────

export async function createAssociation(
  pool: Pool,
  context: TenantContext,
  input: CreateAssociationRequest,
): Promise<Association> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      name: string;
      kind: string;
      parish: string;
      contact_email: string;
      description: string;
      active: boolean;
    }>(
      `INSERT INTO associations (tenant_id, name, kind, parish, contact_email, description, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING id, name, kind, parish, contact_email, description, active`,
      [
        context.tenantId,
        input.name,
        input.kind,
        input.parish,
        input.contactEmail,
        input.description,
        context.userId,
      ],
    );
    const row = result.rows[0]!;
    return {
      id: row.id,
      name: row.name,
      kind: row.kind,
      parish: row.parish,
      contactEmail: row.contact_email,
      description: row.description,
      active: row.active,
    };
  });
}

export async function listAssociations(pool: Pool, tenantId: string): Promise<Association[]> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      id: string;
      name: string;
      kind: string;
      parish: string;
      contact_email: string;
      description: string;
      active: boolean;
    }>(
      `SELECT id, name, kind, parish, contact_email, description, active
         FROM associations WHERE tenant_id = $1 AND active ORDER BY name`,
      [tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      kind: row.kind,
      parish: row.parish,
      contactEmail: row.contact_email,
      description: row.description,
      active: row.active,
    }));
  });
}

export async function createGrantApplication(
  pool: Pool,
  tenantId: string,
  input: CreateGrantApplicationRequest,
): Promise<GrantApplicationCreated> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{ id: string; code: string; status: string }>(
      `INSERT INTO association_grants
         (tenant_id, code, association_name, applicant_name, applicant_email, purpose, amount_cents)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING id, code, status`,
      [
        tenantId,
        code("SUB"),
        input.associationName,
        input.applicantName,
        input.applicantEmail,
        input.purpose,
        input.amountCents,
      ],
    );
    const row = result.rows[0]!;
    return { id: row.id, code: row.code, status: row.status };
  });
}

export async function transitionGrantApplication(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: { status: "in_review" | "approved" | "rejected" | "accounted"; accountabilityNote?: string },
): Promise<{ id: string; status: string }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{ id: string; status: string }>(
      `UPDATE association_grants
          SET status = $3, accountability_note = COALESCE($4, accountability_note)
        WHERE tenant_id = $1 AND id = $2
        RETURNING id, status`,
      [context.tenantId, id, input.status, input.accountabilityNote ?? null],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Grant application not found");
    return row;
  });
}

// ─── Health ──────────────────────────────────────────────────────────────────

export async function createPharmacyDuty(
  pool: Pool,
  context: TenantContext,
  input: CreatePharmacyDutyRequest,
): Promise<PharmacyDuty> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      pharmacy_name: string;
      address: string;
      parish: string;
      phone: string | null;
      duty_date: Date;
      note: string | null;
    }>(
      `INSERT INTO pharmacy_duty (tenant_id, pharmacy_name, address, parish, phone, duty_date, note, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id, pharmacy_name, address, parish, phone, duty_date, note`,
      [
        context.tenantId,
        input.pharmacyName,
        input.address,
        input.parish,
        input.phone ?? null,
        input.dutyDate,
        input.note ?? null,
        context.userId,
      ],
    );
    const row = result.rows[0]!;
    return {
      id: row.id,
      pharmacyName: row.pharmacy_name,
      address: row.address,
      parish: row.parish,
      phone: row.phone,
      dutyDate: dateStr(row.duty_date),
      note: row.note,
    };
  });
}

export async function listPharmacyDuty(
  pool: Pool,
  tenantId: string,
  date?: string,
): Promise<PharmacyDuty[]> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      id: string;
      pharmacy_name: string;
      address: string;
      parish: string;
      phone: string | null;
      duty_date: Date;
      note: string | null;
    }>(
      `SELECT id, pharmacy_name, address, parish, phone, duty_date, note
         FROM pharmacy_duty
        WHERE tenant_id = $1 AND ($2::date IS NULL OR duty_date = $2::date)
        ORDER BY pharmacy_name LIMIT 50`,
      [tenantId, date ?? null],
    );
    return result.rows.map((row) => ({
      id: row.id,
      pharmacyName: row.pharmacy_name,
      address: row.address,
      parish: row.parish,
      phone: row.phone,
      dutyDate: dateStr(row.duty_date),
      note: row.note,
    }));
  });
}

export async function createHealthCampaign(
  pool: Pool,
  context: TenantContext,
  input: CreateHealthCampaignRequest,
): Promise<HealthCampaign> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      title: string;
      description: string;
      location: string;
      starts_at: Date;
      ends_at: Date;
      target_audience: string | null;
    }>(
      `INSERT INTO health_campaigns
         (tenant_id, title, description, location, starts_at, ends_at, target_audience, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id, title, description, location, starts_at, ends_at, target_audience`,
      [
        context.tenantId,
        input.title,
        input.description,
        input.location,
        input.startsAt,
        input.endsAt,
        input.targetAudience ?? null,
        context.userId,
      ],
    );
    const row = result.rows[0]!;
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      location: row.location,
      startsAt: row.starts_at.toISOString(),
      endsAt: row.ends_at.toISOString(),
      targetAudience: row.target_audience,
    };
  });
}

export async function listHealthCampaigns(
  pool: Pool,
  tenantId: string,
): Promise<HealthCampaign[]> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      id: string;
      title: string;
      description: string;
      location: string;
      starts_at: Date;
      ends_at: Date;
      target_audience: string | null;
    }>(
      `SELECT id, title, description, location, starts_at, ends_at, target_audience
         FROM health_campaigns
        WHERE tenant_id = $1 AND ends_at >= now()
        ORDER BY starts_at ASC LIMIT 100`,
      [tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      location: row.location,
      startsAt: row.starts_at.toISOString(),
      endsAt: row.ends_at.toISOString(),
      targetAudience: row.target_audience,
    }));
  });
}

export async function registerForCampaign(
  pool: Pool,
  tenantId: string,
  input: { campaignId: string; citizenName: string; citizenEmail: string; notes?: string },
): Promise<{ id: string }> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const campaign = await client.query(
      `SELECT id FROM health_campaigns WHERE tenant_id = $1 AND id = $2`,
      [tenantId, input.campaignId],
    );
    if (!campaign.rows[0]) throw new NotFoundError("Campaign not found");
    const result = await client.query<{ id: string }>(
      `INSERT INTO campaign_registrations (tenant_id, campaign_id, citizen_name, citizen_email, notes)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [tenantId, input.campaignId, input.citizenName, input.citizenEmail, input.notes ?? null],
    );
    return { id: result.rows[0]!.id };
  });
}

// ─── Tourism ─────────────────────────────────────────────────────────────────

export async function createTourismRoute(
  pool: Pool,
  context: TenantContext,
  input: CreateTourismRouteRequest,
): Promise<TourismRoute> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      title: string;
      description: string;
      parish: string;
      distance_metres: number;
      duration_minutes: number;
    }>(
      `INSERT INTO tourism_routes
         (tenant_id, title, description, parish, distance_metres, duration_minutes, gpx_text, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id, title, description, parish, distance_metres, duration_minutes`,
      [
        context.tenantId,
        input.title,
        input.description,
        input.parish,
        input.distanceMetres,
        input.durationMinutes,
        input.gpxText,
        context.userId,
      ],
    );
    const row = result.rows[0]!;
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      parish: row.parish,
      distanceMetres: row.distance_metres,
      durationMinutes: row.duration_minutes,
    };
  });
}

export async function listTourismRoutes(pool: Pool, tenantId: string): Promise<TourismRoute[]> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      id: string;
      title: string;
      description: string;
      parish: string;
      distance_metres: number;
      duration_minutes: number;
    }>(
      `SELECT id, title, description, parish, distance_metres, duration_minutes
         FROM tourism_routes WHERE tenant_id = $1 ORDER BY title`,
      [tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      parish: row.parish,
      distanceMetres: row.distance_metres,
      durationMinutes: row.duration_minutes,
    }));
  });
}

export async function getTourismRouteGpx(
  pool: Pool,
  tenantId: string,
  id: string,
): Promise<{ title: string; gpxText: string }> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{ title: string; gpx_text: string }>(
      `SELECT title, gpx_text FROM tourism_routes WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Tourism route not found");
    return { title: row.title, gpxText: row.gpx_text };
  });
}

// ─── Commerce ────────────────────────────────────────────────────────────────

export async function createCommerceListing(
  pool: Pool,
  context: TenantContext,
  input: CreateCommerceListingRequest,
): Promise<CommerceListing> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      address: string;
      zone: string;
      area_square_metres: number;
      rent_cents: string | null;
      description: string;
      contact: string | null;
      available: boolean;
    }>(
      `INSERT INTO commerce_listings
         (tenant_id, address, zone, area_square_metres, rent_cents, description, contact, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id, address, zone, area_square_metres, rent_cents, description, contact, available`,
      [
        context.tenantId,
        input.address,
        input.zone,
        input.areaSquareMetres,
        input.rentCents ?? null,
        input.description,
        input.contact ?? null,
        context.userId,
      ],
    );
    const row = result.rows[0]!;
    return {
      id: row.id,
      address: row.address,
      zone: row.zone,
      areaSquareMetres: row.area_square_metres,
      rentCents: row.rent_cents === null ? null : Number(row.rent_cents),
      description: row.description,
      contact: row.contact,
      available: row.available,
    };
  });
}

export async function listCommerceListings(
  pool: Pool,
  tenantId: string,
): Promise<CommerceListing[]> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      id: string;
      address: string;
      zone: string;
      area_square_metres: number;
      rent_cents: string | null;
      description: string;
      contact: string | null;
      available: boolean;
    }>(
      `SELECT id, address, zone, area_square_metres, rent_cents, description, contact, available
         FROM commerce_listings
        WHERE tenant_id = $1 AND available ORDER BY zone, address LIMIT 200`,
      [tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      address: row.address,
      zone: row.zone,
      areaSquareMetres: row.area_square_metres,
      rentCents: row.rent_cents === null ? null : Number(row.rent_cents),
      description: row.description,
      contact: row.contact,
      available: row.available,
    }));
  });
}

export async function createStallLicence(
  pool: Pool,
  context: TenantContext,
  input: CreateStallLicenceRequest,
): Promise<StallLicenceCreated> {
  if (input.endsOn < input.startsOn) throw new BadRequestError("endsOn must be on or after startsOn");
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      holder_name: string;
      market_zone: string;
      stall_number: string;
      starts_on: Date;
      ends_on: Date;
      status: string;
    }>(
      `INSERT INTO stall_licences
         (tenant_id, code, holder_name, market_zone, stall_number, starts_on, ends_on, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id, code, holder_name, market_zone, stall_number, starts_on, ends_on, status`,
      [
        context.tenantId,
        code("LIC"),
        input.holderName,
        input.marketZone,
        input.stallNumber,
        input.startsOn,
        input.endsOn,
        context.userId,
      ],
    );
    const row = result.rows[0]!;
    return {
      id: row.id,
      code: row.code,
      holderName: row.holder_name,
      marketZone: row.market_zone,
      stallNumber: row.stall_number,
      startsOn: dateStr(row.starts_on),
      endsOn: dateStr(row.ends_on),
      status: row.status,
    };
  });
}

export async function verifyStallLicence(
  pool: Pool,
  tenantId: string,
  licenceCode: string,
): Promise<StallLicenceCreated> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      holder_name: string;
      market_zone: string;
      stall_number: string;
      starts_on: Date;
      ends_on: Date;
      status: string;
    }>(
      `SELECT id, code, holder_name, market_zone, stall_number, starts_on, ends_on, status
         FROM stall_licences WHERE tenant_id = $1 AND code = $2`,
      [tenantId, licenceCode],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Licence not found");
    return {
      id: row.id,
      code: row.code,
      holderName: row.holder_name,
      marketZone: row.market_zone,
      stallNumber: row.stall_number,
      startsOn: dateStr(row.starts_on),
      endsOn: dateStr(row.ends_on),
      status: row.status,
    };
  });
}

export async function createInvestorInterest(
  pool: Pool,
  context: TenantContext,
  input: CreateInvestorInterestRequest,
): Promise<{ id: string }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{ id: string }>(
      `INSERT INTO investor_interests
         (tenant_id, company_name, contact_name, contact_email, sector, zone_interest, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id`,
      [
        context.tenantId,
        input.companyName,
        input.contactName,
        input.contactEmail,
        input.sector,
        input.zoneInterest ?? null,
        input.notes ?? null,
        context.userId,
      ],
    );
    return { id: result.rows[0]!.id };
  });
}

export async function listInvestorInterests(
  pool: Pool,
  context: TenantContext,
): Promise<
  {
    id: string;
    companyName: string;
    contactName: string;
    contactEmail: string;
    sector: string;
    zoneInterest: string | null;
    status: string;
  }[]
> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      company_name: string;
      contact_name: string;
      contact_email: string;
      sector: string;
      zone_interest: string | null;
      status: string;
    }>(
      `SELECT id, company_name, contact_name, contact_email, sector, zone_interest, status
         FROM investor_interests WHERE tenant_id = $1
        ORDER BY created_at DESC, id DESC LIMIT 200`,
      [context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      companyName: row.company_name,
      contactName: row.contact_name,
      contactEmail: row.contact_email,
      sector: row.sector,
      zoneInterest: row.zone_interest,
      status: row.status,
    }));
  });
}

// ─── Cemeteries ──────────────────────────────────────────────────────────────

export async function createCemeteryPlot(
  pool: Pool,
  context: TenantContext,
  input: CreateCemeteryPlotRequest,
): Promise<{ id: string }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    try {
      const result = await client.query<{ id: string }>(
        `INSERT INTO cemetery_plots
           (tenant_id, plot_ref, zone, kind, deceased_name, holder_name, concession_expires_on, notes, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         RETURNING id`,
        [
          context.tenantId,
          input.plotRef,
          input.zone,
          input.kind,
          input.deceasedName ?? null,
          input.holderName ?? null,
          input.concessionExpiresOn ?? null,
          input.notes ?? null,
          context.userId,
        ],
      );
      return { id: result.rows[0]!.id };
    } catch (error) {
      if ((error as { code?: string }).code === "23505") {
        throw new ConflictError("A plot with this reference already exists");
      }
      throw error;
    }
  });
}

export async function searchCemeteryPlots(
  pool: Pool,
  tenantId: string,
  query: string,
): Promise<CemeteryPlotSearchResult[]> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      plot_ref: string;
      zone: string;
      kind: string;
      status: string;
    }>(
      `SELECT plot_ref, zone, kind, status
         FROM cemetery_plots
        WHERE tenant_id = $1
          AND (deceased_name ILIKE '%' || $2 || '%' OR holder_name ILIKE '%' || $2 || '%'
               OR plot_ref ILIKE '%' || $2 || '%')
        ORDER BY zone, plot_ref LIMIT 50`,
      [tenantId, query],
    );
    return result.rows.map((row) => ({
      plotRef: row.plot_ref,
      zone: row.zone,
      kind: row.kind,
      status: row.status,
    }));
  });
}
