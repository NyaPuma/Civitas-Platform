import { z } from "zod";

// ─── Social support cases (restricted, encrypted notes) ──────────────────────

export const SOCIAL_CASE_STATUSES = [
  "received",
  "in_review",
  "approved",
  "rejected",
  "concluded",
] as const;
export type SocialCaseStatus = (typeof SOCIAL_CASE_STATUSES)[number];

export const createSocialCaseRequestSchema = z.object({
  beneficiaryName: z.string().trim().min(2).max(200),
  contactEmail: z.string().email().max(254),
  householdSize: z.number().int().min(1).max(50),
  parish: z.string().trim().min(1).max(200),
  benefitType: z.string().trim().min(1).max(200),
  description: z.string().trim().min(3).max(5000),
});
export type CreateSocialCaseRequest = z.infer<
  typeof createSocialCaseRequestSchema
>;

export const socialCaseCreatedSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  status: z.enum(SOCIAL_CASE_STATUSES),
  createdAt: z.string(),
});
export type SocialCaseCreated = z.infer<typeof socialCaseCreatedSchema>;

// ─── Housing ─────────────────────────────────────────────────────────────────

export const HOUSING_PROPERTY_STATUSES = [
  "available",
  "occupied",
  "maintenance",
] as const;
export type HousingPropertyStatus = (typeof HOUSING_PROPERTY_STATUSES)[number];

export const createHousingPropertyRequestSchema = z.object({
  reference: z.string().trim().min(1).max(60),
  typology: z.string().trim().min(1).max(20),
  parish: z.string().trim().min(1).max(200),
  address: z.string().trim().min(3).max(300),
  monthlyRentCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  notes: z.string().trim().max(2000).optional(),
});
export type CreateHousingPropertyRequest = z.infer<
  typeof createHousingPropertyRequestSchema
>;

export const housingPropertySchema = z.object({
  id: z.string().uuid(),
  reference: z.string(),
  typology: z.string(),
  parish: z.string(),
  address: z.string(),
  monthlyRentCents: z.number(),
  status: z.enum(HOUSING_PROPERTY_STATUSES),
  notes: z.string().nullable(),
});
export type HousingProperty = z.infer<typeof housingPropertySchema>;

export const createHousingApplicationRequestSchema = z.object({
  applicantName: z.string().trim().min(2).max(200),
  email: z.string().email().max(254),
  householdSize: z.number().int().min(1).max(50),
  monthlyIncomeCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  desiredTypology: z.string().trim().min(1).max(20),
  notes: z.string().trim().max(2000).optional(),
});
export type CreateHousingApplicationRequest = z.infer<
  typeof createHousingApplicationRequestSchema
>;

export const housingApplicationCreatedSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  status: z.string(),
  createdAt: z.string(),
});
export type HousingApplicationCreated = z.infer<
  typeof housingApplicationCreatedSchema
>;

// ─── Education ───────────────────────────────────────────────────────────────

export const createEducationEnrolmentRequestSchema = z.object({
  childName: z.string().trim().min(2).max(200),
  guardianName: z.string().trim().min(2).max(200),
  guardianEmail: z.string().email().max(254),
  school: z.string().trim().min(1).max(200),
  level: z.string().trim().min(1).max(100),
  mealPlan: z.boolean().default(false),
  transport: z.boolean().default(false),
  allergies: z.string().trim().max(1000).optional(),
  activityName: z.string().trim().max(200).optional(),
});
export type CreateEducationEnrolmentRequest = z.infer<
  typeof createEducationEnrolmentRequestSchema
>;

export const educationEnrolmentCreatedSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  status: z.string(),
});
export type EducationEnrolmentCreated = z.infer<
  typeof educationEnrolmentCreatedSchema
>;

export const createEducationMealRequestSchema = z.object({
  school: z.string().trim().min(1).max(200),
  mealDate: z.string().date(),
  menuText: z.string().trim().min(1).max(3000),
  allergenNotes: z.string().trim().max(1000).optional(),
});
export type CreateEducationMealRequest = z.infer<
  typeof createEducationMealRequestSchema
>;

export const educationMealSchema = z.object({
  id: z.string().uuid(),
  school: z.string(),
  mealDate: z.string(),
  menuText: z.string(),
  allergenNotes: z.string().nullable(),
});
export type EducationMeal = z.infer<typeof educationMealSchema>;

// ─── Culture / sport / library ───────────────────────────────────────────────

export const createCultureSpaceRequestSchema = z.object({
  name: z.string().trim().min(2).max(200),
  kind: z.enum(["library", "theatre", "sports", "other"]),
  capacity: z.number().int().min(1).max(100000),
  location: z.string().trim().min(1).max(300),
});
export type CreateCultureSpaceRequest = z.infer<
  typeof createCultureSpaceRequestSchema
>;

export const cultureSpaceSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  kind: z.string(),
  capacity: z.number(),
  location: z.string(),
  active: z.boolean(),
});
export type CultureSpace = z.infer<typeof cultureSpaceSchema>;

export const createCultureBookingRequestSchema = z.object({
  spaceId: z.string().uuid(),
  citizenName: z.string().trim().min(2).max(200),
  citizenEmail: z.string().email().max(254),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  purpose: z.string().trim().min(2).max(500),
});
export type CreateCultureBookingRequest = z.infer<
  typeof createCultureBookingRequestSchema
>;

export const cultureBookingCreatedSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  status: z.string(),
});
export type CultureBookingCreated = z.infer<typeof cultureBookingCreatedSchema>;

export const createLibraryBookRequestSchema = z.object({
  title: z.string().trim().min(1).max(300),
  author: z.string().trim().min(1).max(200),
  isbn: z.string().trim().max(30).optional(),
  copies: z.number().int().min(1).max(10000).default(1),
});
export type CreateLibraryBookRequest = z.infer<
  typeof createLibraryBookRequestSchema
>;

export const libraryBookSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  author: z.string(),
  isbn: z.string().nullable(),
  copies: z.number(),
  loanedOut: z.number(),
});
export type LibraryBook = z.infer<typeof libraryBookSchema>;

// ─── Associations & grants ───────────────────────────────────────────────────

export const createAssociationRequestSchema = z.object({
  name: z.string().trim().min(2).max(200),
  kind: z.string().trim().min(1).max(100),
  parish: z.string().trim().min(1).max(200),
  contactEmail: z.string().email().max(254),
  description: z.string().trim().max(3000).default(""),
});
export type CreateAssociationRequest = z.infer<
  typeof createAssociationRequestSchema
>;

export const associationSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  kind: z.string(),
  parish: z.string(),
  contactEmail: z.string(),
  description: z.string(),
  active: z.boolean(),
});
export type Association = z.infer<typeof associationSchema>;

export const createGrantApplicationRequestSchema = z.object({
  associationName: z.string().trim().min(2).max(200),
  applicantName: z.string().trim().min(2).max(200),
  applicantEmail: z.string().email().max(254),
  purpose: z.string().trim().min(3).max(1000),
  amountCents: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
});
export type CreateGrantApplicationRequest = z.infer<
  typeof createGrantApplicationRequestSchema
>;

export const grantApplicationCreatedSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  status: z.string(),
});
export type GrantApplicationCreated = z.infer<
  typeof grantApplicationCreatedSchema
>;

// ─── Health ──────────────────────────────────────────────────────────────────

export const createPharmacyDutyRequestSchema = z.object({
  pharmacyName: z.string().trim().min(2).max(200),
  address: z.string().trim().min(3).max(300),
  parish: z.string().trim().min(1).max(200),
  phone: z.string().trim().max(40).optional(),
  dutyDate: z.string().date(),
  note: z.string().trim().max(500).optional(),
});
export type CreatePharmacyDutyRequest = z.infer<
  typeof createPharmacyDutyRequestSchema
>;

export const pharmacyDutySchema = z.object({
  id: z.string().uuid(),
  pharmacyName: z.string(),
  address: z.string(),
  parish: z.string(),
  phone: z.string().nullable(),
  dutyDate: z.string(),
  note: z.string().nullable(),
});
export type PharmacyDuty = z.infer<typeof pharmacyDutySchema>;

export const createHealthCampaignRequestSchema = z.object({
  title: z.string().trim().min(3).max(300),
  description: z.string().trim().max(3000),
  location: z.string().trim().min(1).max(300),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  targetAudience: z.string().trim().max(300).optional(),
});
export type CreateHealthCampaignRequest = z.infer<
  typeof createHealthCampaignRequestSchema
>;

export const healthCampaignSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string(),
  location: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  targetAudience: z.string().nullable(),
});
export type HealthCampaign = z.infer<typeof healthCampaignSchema>;

// ─── Tourism routes ──────────────────────────────────────────────────────────

export const createTourismRouteRequestSchema = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(3000),
  parish: z.string().trim().min(1).max(200),
  distanceMetres: z.number().int().min(1).max(1_000_000),
  durationMinutes: z.number().int().min(1).max(100_000),
  gpxText: z.string().min(10).max(2_000_000),
});
export type CreateTourismRouteRequest = z.infer<
  typeof createTourismRouteRequestSchema
>;

export const tourismRouteSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string(),
  parish: z.string(),
  distanceMetres: z.number(),
  durationMinutes: z.number(),
});
export type TourismRoute = z.infer<typeof tourismRouteSchema>;

// ─── Commerce ────────────────────────────────────────────────────────────────

export const createCommerceListingRequestSchema = z.object({
  address: z.string().trim().min(3).max(300),
  zone: z.string().trim().min(1).max(200),
  areaSquareMetres: z.number().int().min(1).max(1_000_000),
  rentCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  description: z.string().trim().max(2000).default(""),
  contact: z.string().trim().max(254).optional(),
});
export type CreateCommerceListingRequest = z.infer<
  typeof createCommerceListingRequestSchema
>;

export const commerceListingSchema = z.object({
  id: z.string().uuid(),
  address: z.string(),
  zone: z.string(),
  areaSquareMetres: z.number(),
  rentCents: z.number().nullable(),
  description: z.string(),
  contact: z.string().nullable(),
  available: z.boolean(),
});
export type CommerceListing = z.infer<typeof commerceListingSchema>;

export const createStallLicenceRequestSchema = z.object({
  holderName: z.string().trim().min(2).max(200),
  marketZone: z.string().trim().min(1).max(200),
  stallNumber: z.string().trim().min(1).max(40),
  startsOn: z.string().date(),
  endsOn: z.string().date(),
});
export type CreateStallLicenceRequest = z.infer<
  typeof createStallLicenceRequestSchema
>;

export const stallLicenceCreatedSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  holderName: z.string(),
  marketZone: z.string(),
  stallNumber: z.string(),
  startsOn: z.string(),
  endsOn: z.string(),
  status: z.string(),
});
export type StallLicenceCreated = z.infer<typeof stallLicenceCreatedSchema>;

// ─── Investor interests (staff only) ─────────────────────────────────────────

export const createInvestorInterestRequestSchema = z.object({
  companyName: z.string().trim().min(2).max(200),
  contactName: z.string().trim().min(2).max(200),
  contactEmail: z.string().email().max(254),
  sector: z.string().trim().min(1).max(200),
  zoneInterest: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(3000).optional(),
});
export type CreateInvestorInterestRequest = z.infer<
  typeof createInvestorInterestRequestSchema
>;

// ─── Cemeteries ──────────────────────────────────────────────────────────────

export const createCemeteryPlotRequestSchema = z.object({
  plotRef: z.string().trim().min(1).max(60),
  zone: z.string().trim().min(1).max(200),
  kind: z.enum(["grave", "mausoleum", "niche"]),
  deceasedName: z.string().trim().max(200).optional(),
  holderName: z.string().trim().max(200).optional(),
  concessionExpiresOn: z.string().date().optional(),
  notes: z.string().trim().max(2000).optional(),
});
export type CreateCemeteryPlotRequest = z.infer<
  typeof createCemeteryPlotRequestSchema
>;

export const cemeteryPlotSearchResultSchema = z.object({
  plotRef: z.string(),
  zone: z.string(),
  kind: z.string(),
  status: z.string(),
});
export type CemeteryPlotSearchResult = z.infer<
  typeof cemeteryPlotSearchResultSchema
>;
