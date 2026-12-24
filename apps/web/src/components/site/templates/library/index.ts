/*
 * The library's shelves, each with its templates in the order someone needs them. A new template is a file on its shelf
 * (../format.ts says how one is written), and its line here; library.test.ts reads every one.
 */
import beehivePlacement from "./animals-outdoors/beehive-placement";
import dogBoardingAgreement from "./animals-outdoors/dog-boarding-agreement";
import dogGroomingRelease from "./animals-outdoors/dog-grooming-release";
import dogTrainingAgreement from "./animals-outdoors/dog-training-agreement";
import dogWalking from "./animals-outdoors/dog-walking";
import farmShare from "./animals-outdoors/farm-share";
import farmlandLease from "./animals-outdoors/farmland-lease";
import firewoodTimberSale from "./animals-outdoors/firewood-timber-sale";
import fishingAccess from "./animals-outdoors/fishing-access";
import grazingLease from "./animals-outdoors/grazing-lease";
import haySale from "./animals-outdoors/hay-sale";
import horseBoarding from "./animals-outdoors/horse-boarding";
import horseLease from "./animals-outdoors/horse-lease";
import horseSale from "./animals-outdoors/horse-sale";
import huntingLease from "./animals-outdoors/hunting-lease";
import livestockSale from "./animals-outdoors/livestock-sale";
import mapleTapping from "./animals-outdoors/maple-tapping";
import petAdoption from "./animals-outdoors/pet-adoption";
import petSitting from "./animals-outdoors/pet-sitting";
import puppySale from "./animals-outdoors/puppy-sale";
import ridingLessonRelease from "./animals-outdoors/riding-lesson-release";
import studService from "./animals-outdoors/stud-service";
import affiliateAgreement from "./business/affiliate-agreement";
import assetPurchaseAgreement from "./business/asset-purchase-agreement";
import assignmentOfContract from "./business/assignment-of-contract";
import billOfSale from "./business/bill-of-sale";
import changeOrder from "./business/change-order";
import coMarketingAgreement from "./business/co-marketing-agreement";
import consignmentAgreement from "./business/consignment-agreement";
import consultingAgreement from "./business/consulting-agreement";
import contractAmendment from "./business/contract-amendment";
import distributionAgreement from "./business/distribution-agreement";
import equipmentRental from "./business/equipment-rental";
import indemnityAgreement from "./business/indemnity-agreement";
import independentContractorAgreement from "./business/independent-contractor-agreement";
import jointVentureAgreement from "./business/joint-venture-agreement";
import letterOfIntent from "./business/letter-of-intent";
import manufacturingAgreement from "./business/manufacturing-agreement";
import masterServicesAgreement from "./business/master-services-agreement";
import membershipInterestPurchase from "./business/membership-interest-purchase";
import memorandumOfUnderstanding from "./business/memorandum-of-understanding";
import mutualNda from "./business/mutual-nda";
import mutualRelease from "./business/mutual-release";
import nonCircumventionAgreement from "./business/non-circumvention-agreement";
import nonCompeteSaleOfBusiness from "./business/non-compete-sale-of-business";
import noticeOfBreach from "./business/notice-of-breach";
import oneWayNda from "./business/one-way-nda";
import partnershipDissolution from "./business/partnership-dissolution";
import purchaseAgreementGoods from "./business/purchase-agreement-goods";
import purchaseOrder from "./business/purchase-order";
import referralAgreement from "./business/referral-agreement";
import retainerAgreement from "./business/retainer-agreement";
import salesRepresentativeAgreement from "./business/sales-representative-agreement";
import settlementAgreement from "./business/settlement-agreement";
import statementOfWork from "./business/statement-of-work";
import stockPurchaseAgreement from "./business/stock-purchase-agreement";
import terminationLetter from "./business/termination-letter";
import affidavit from "./court/affidavit";
import answer from "./court/answer";
import arbitrationAgreement from "./court/arbitration-agreement";
import commonInterestAgreement from "./court/common-interest-agreement";
import corporateDisclosureStatement from "./court/corporate-disclosure-statement";
import debtLawsuitAnswer from "./court/debt-lawsuit-answer";
import declaration from "./court/declaration";
import depositionNotice from "./court/deposition-notice";
import discoveryLetter from "./court/discovery-letter";
import discoveryPlan from "./court/discovery-plan";
import documentRequests from "./court/document-requests";
import federalComplaint from "./court/federal-complaint";
import initialDisclosures from "./court/initial-disclosures";
import interrogatories from "./court/interrogatories";
import juryDemand from "./court/jury-demand";
import litigationHold from "./court/litigation-hold";
import mediationAgreement from "./court/mediation-agreement";
import motionForExtension from "./court/motion-for-extension";
import motionForSummaryJudgment from "./court/motion-for-summary-judgment";
import motionInLimine from "./court/motion-in-limine";
import motionToCompel from "./court/motion-to-compel";
import motionToDismiss from "./court/motion-to-dismiss";
import motionToSeal from "./court/motion-to-seal";
import motionToWithdraw from "./court/motion-to-withdraw";
import noticeOfAppeal from "./court/notice-of-appeal";
import noticeOfAppearance from "./court/notice-of-appearance";
import noticeOfRemoval from "./court/notice-of-removal";
import offerOfJudgment from "./court/offer-of-judgment";
import privilegeLog from "./court/privilege-log";
import proHacViceMotion from "./court/pro-hac-vice-motion";
import proposedOrder from "./court/proposed-order";
import protectiveOrder from "./court/protective-order";
import requestsForAdmission from "./court/requests-for-admission";
import setAsideDefault from "./court/set-aside-default";
import smallClaimsStatement from "./court/small-claims-statement";
import stipulationOfDismissal from "./court/stipulation-of-dismissal";
import subpoenaObjections from "./court/subpoena-objections";
import tollingAgreement from "./court/tolling-agreement";
import artCommissionAgreement from "./creative/art-commission-agreement";
import artistManagement from "./creative/artist-management";
import bandAgreement from "./creative/band-agreement";
import beatLicense from "./creative/beat-license";
import bookPublishingAgreement from "./creative/book-publishing-agreement";
import coAuthorAgreement from "./creative/co-author-agreement";
import contestRules from "./creative/contest-rules";
import esportsPlayerAgreement from "./creative/esports-player-agreement";
import filmCrewAgreement from "./creative/film-crew-agreement";
import galleryConsignment from "./creative/gallery-consignment";
import ghostwritingAgreement from "./creative/ghostwriting-agreement";
import influencerAgreement from "./creative/influencer-agreement";
import livePerformanceAgreement from "./creative/live-performance-agreement";
import locationRelease from "./creative/location-release";
import logoDesignAgreement from "./creative/logo-design-agreement";
import muralAgreement from "./creative/mural-agreement";
import nilAgreement from "./creative/nil-agreement";
import optionAgreement from "./creative/option-agreement";
import photoRelease from "./creative/photo-release";
import photographyContract from "./creative/photography-contract";
import podcastCoHostAgreement from "./creative/podcast-co-host-agreement";
import podcastGuestRelease from "./creative/podcast-guest-release";
import recordingAgreement from "./creative/recording-agreement";
import socialMediaManagement from "./creative/social-media-management";
import splitSheet from "./creative/split-sheet";
import syncLicense from "./creative/sync-license";
import ugcLicense from "./creative/ugc-license";
import websiteDesignAgreement from "./creative/website-design-agreement";
import babysittingAgreement from "./family/babysitting-agreement";
import childMedicalConsent from "./family/child-medical-consent";
import childSupportModificationLetter from "./family/child-support-modification-letter";
import childTravelConsent from "./family/child-travel-consent";
import cohabitationAgreement from "./family/cohabitation-agreement";
import grandparentCaregiverAgreement from "./family/grandparent-caregiver-agreement";
import knownDonorAgreement from "./family/known-donor-agreement";
import nameChangePetition from "./family/name-change-petition";
import parentingPlan from "./family/parenting-plan";
import petCustodyAgreement from "./family/pet-custody-agreement";
import postnuptialAgreement from "./family/postnuptial-agreement";
import prenuptialAgreement from "./family/prenuptial-agreement";
import separationAgreement from "./family/separation-agreement";
import temporaryGuardianship from "./family/temporary-guardianship";
import adverseActionNotices from "./hiring/adverse-action-notices";
import aiUsePolicy from "./hiring/ai-use-policy";
import antiHarassmentPolicy from "./hiring/anti-harassment-policy";
import backgroundCheckDisclosure from "./hiring/background-check-disclosure";
import caregiverAgreement from "./hiring/caregiver-agreement";
import commissionPlan from "./hiring/commission-plan";
import employeeConfidentialityAgreement from "./hiring/employee-confidentiality-agreement";
import employeeHandbook from "./hiring/employee-handbook";
import employmentAgreement from "./hiring/employment-agreement";
import equipmentAgreement from "./hiring/equipment-agreement";
import expensePolicy from "./hiring/expense-policy";
import internshipAgreement from "./hiring/internship-agreement";
import jobApplication from "./hiring/job-application";
import layoffNotice from "./hiring/layoff-notice";
import nannyAgreement from "./hiring/nanny-agreement";
import nonCompeteAgreement from "./hiring/non-compete-agreement";
import offerLetter from "./hiring/offer-letter";
import performanceImprovementPlan from "./hiring/performance-improvement-plan";
import referenceRelease from "./hiring/reference-release";
import remoteWorkAgreement from "./hiring/remote-work-agreement";
import severanceAgreement from "./hiring/severance-agreement";
import socialMediaPolicy from "./hiring/social-media-policy";
import terminationNotice from "./hiring/termination-notice";
import writtenWarning from "./hiring/written-warning";
import boothRental from "./homes-land/booth-rental";
import coOwnershipAgreement from "./homes-land/co-ownership-agreement";
import cohostAgreement from "./homes-land/cohost-agreement";
import commercialLease from "./homes-land/commercial-lease";
import commercialSublease from "./homes-land/commercial-sublease";
import constructionChangeOrder from "./homes-land/construction-change-order";
import easementAgreement from "./homes-land/easement-agreement";
import estoppelCertificate from "./homes-land/estoppel-certificate";
import fenceAgreement from "./homes-land/fence-agreement";
import homeImprovementContract from "./homes-land/home-improvement-contract";
import homePurchaseAgreement from "./homes-land/home-purchase-agreement";
import landlordEntryNotice from "./homes-land/landlord-entry-notice";
import lateRentNotice from "./homes-land/late-rent-notice";
import leadPaintDisclosure from "./homes-land/lead-paint-disclosure";
import leaseGuaranty from "./homes-land/lease-guaranty";
import leaseOption from "./homes-land/lease-option";
import leaseRenewal from "./homes-land/lease-renewal";
import leaseTerminationAgreement from "./homes-land/lease-termination-agreement";
import leaseViolationNotice from "./homes-land/lease-violation-notice";
import lienWaiver from "./homes-land/lien-waiver";
import monthToMonthLease from "./homes-land/month-to-month-lease";
import moveInChecklist from "./homes-land/move-in-checklist";
import noticeToVacate from "./homes-land/notice-to-vacate";
import parkingSpaceRental from "./homes-land/parking-space-rental";
import petAddendum from "./homes-land/pet-addendum";
import propertyManagementAgreement from "./homes-land/property-management-agreement";
import purchaseCounteroffer from "./homes-land/purchase-counteroffer";
import quitclaimDeed from "./homes-land/quitclaim-deed";
import rentIncreaseNotice from "./homes-land/rent-increase-notice";
import rentReceipt from "./homes-land/rent-receipt";
import rentalApplication from "./homes-land/rental-application";
import residentialLease from "./homes-land/residential-lease";
import roommateAgreement from "./homes-land/roommate-agreement";
import securityDepositStatement from "./homes-land/security-deposit-statement";
import shortTermRental from "./homes-land/short-term-rental";
import storageSpaceRental from "./homes-land/storage-space-rental";
import subcontractorAgreement from "./homes-land/subcontractor-agreement";
import subleaseAgreement from "./homes-land/sublease-agreement";
import warrantyDeed from "./homes-land/warranty-deed";
import copyrightAssignment from "./ideas-brands/copyright-assignment";
import copyrightCeaseAndDesist from "./ideas-brands/copyright-cease-and-desist";
import copyrightLicense from "./ideas-brands/copyright-license";
import dmcaCounterNotice from "./ideas-brands/dmca-counter-notice";
import dmcaTakedown from "./ideas-brands/dmca-takedown";
import franchiseStyleBrandLicense from "./ideas-brands/franchise-style-brand-license";
import inventionDisclosure from "./ideas-brands/invention-disclosure";
import patentLicense from "./ideas-brands/patent-license";
import trademarkAssignment from "./ideas-brands/trademark-assignment";
import trademarkCeaseAndDesist from "./ideas-brands/trademark-cease-and-desist";
import trademarkCoexistence from "./ideas-brands/trademark-coexistence";
import trademarkLicense from "./ideas-brands/trademark-license";
import workForHireAgreement from "./ideas-brands/work-for-hire-agreement";
import characterLetter from "./immigration/character-letter";
import employmentVerificationLetter from "./immigration/employment-verification-letter";
import expertOpinionLetter from "./immigration/expert-opinion-letter";
import filingCoverLetter from "./immigration/filing-cover-letter";
import hardshipLetter from "./immigration/hardship-letter";
import immigrationRecordsRequest from "./immigration/immigration-records-request";
import invitationLetter from "./immigration/invitation-letter";
import personalDeclaration from "./immigration/personal-declaration";
import relationshipAffidavit from "./immigration/relationship-affidavit";
import translationCertificate from "./immigration/translation-certificate";
import aiUseConsent from "./law-office/ai-use-consent";
import cardAuthorization from "./law-office/card-authorization";
import clientIntakeForm from "./law-office/client-intake-form";
import clientStatusLetter from "./law-office/client-status-letter";
import closingLetter from "./law-office/closing-letter";
import coCounselAgreement from "./law-office/co-counsel-agreement";
import conflictWaiver from "./law-office/conflict-waiver";
import contingencyFeeAgreement from "./law-office/contingency-fee-agreement";
import contractLawyerAgreement from "./law-office/contract-lawyer-agreement";
import declinationLetter from "./law-office/declination-letter";
import disengagementLetter from "./law-office/disengagement-letter";
import engagementLetterHourly from "./law-office/engagement-letter-hourly";
import expertWitnessAgreement from "./law-office/expert-witness-agreement";
import fileRetentionPolicy from "./law-office/file-retention-policy";
import firmAiPolicy from "./law-office/firm-ai-policy";
import flatFeeAgreement from "./law-office/flat-fee-agreement";
import jointRepresentationConsent from "./law-office/joint-representation-consent";
import letterOfProtection from "./law-office/letter-of-protection";
import letterOfRepresentation from "./law-office/letter-of-representation";
import limitedScopeAgreement from "./law-office/limited-scope-agreement";
import ofCounselAgreement from "./law-office/of-counsel-agreement";
import retainerReplenishmentLetter from "./law-office/retainer-replenishment-letter";
import settlementAuthorityLetter from "./law-office/settlement-authority-letter";
import successionPlan from "./law-office/succession-plan";
import thirdPartyPayerLetter from "./law-office/third-party-payer-letter";
import accommodationRequest from "./letters/accommodation-request";
import arbitrationOptOut from "./letters/arbitration-opt-out";
import assistanceAnimalRequest from "./letters/assistance-animal-request";
import authorizationLetter from "./letters/authorization-letter";
import cancelMembership from "./letters/cancel-membership";
import ceaseDesistLetter from "./letters/cease-desist-letter";
import characterReferenceCourt from "./letters/character-reference-court";
import claimNoticeLetter from "./letters/claim-notice-letter";
import contractorDemand from "./letters/contractor-demand";
import depositDemand from "./letters/deposit-demand";
import endLawyerLetter from "./letters/end-lawyer-letter";
import familyLeaveRequest from "./letters/family-leave-request";
import foiaRequest from "./letters/foia-request";
import hoaDisputeLetter from "./letters/hoa-dispute-letter";
import injuryDemandLetter from "./letters/injury-demand-letter";
import insuranceAppeal from "./letters/insurance-appeal";
import insuranceClaimDispute from "./letters/insurance-claim-dispute";
import irsPenaltyLetter from "./letters/irs-penalty-letter";
import itemizedBillRequest from "./letters/itemized-bill-request";
import juryDutyLetter from "./letters/jury-duty-letter";
import lemonLawLetter from "./letters/lemon-law-letter";
import medicalBillDispute from "./letters/medical-bill-dispute";
import medicalRecordsRequest from "./letters/medical-records-request";
import militaryLeaseTermination from "./letters/military-lease-termination";
import noiseComplaintLetter from "./letters/noise-complaint-letter";
import parkingTicketAppeal from "./letters/parking-ticket-appeal";
import personnelFileRequest from "./letters/personnel-file-request";
import propertyTaxAppeal from "./letters/property-tax-appeal";
import publicRecordsRequest from "./letters/public-records-request";
import refundDemand from "./letters/refund-demand";
import repairRequest from "./letters/repair-request";
import residencyLetter from "./letters/residency-letter";
import resignationLetter from "./letters/resignation-letter";
import robocallLetter from "./letters/robocall-letter";
import specialEducationRequest from "./letters/special-education-request";
import timeshareCancellation from "./letters/timeshare-cancellation";
import unemploymentAppeal from "./letters/unemployment-appeal";
import wageDemand from "./letters/wage-demand";
import workInjuryNotice from "./letters/work-injury-notice";
import workplaceComplaint from "./letters/workplace-complaint";
import bankFraudDispute from "./money/bank-fraud-dispute";
import billingErrorLetter from "./money/billing-error-letter";
import creditDisputeLetter from "./money/credit-dispute-letter";
import debtSettlementAgreement from "./money/debt-settlement-agreement";
import debtValidationLetter from "./money/debt-validation-letter";
import demandForPayment from "./money/demand-for-payment";
import familyLoanAgreement from "./money/family-loan-agreement";
import giftLetter from "./money/gift-letter";
import goodwillLetter from "./money/goodwill-letter";
import identityTheftLetter from "./money/identity-theft-letter";
import iou from "./money/iou";
import lenderHardshipLetter from "./money/lender-hardship-letter";
import paidInFullLetter from "./money/paid-in-full-letter";
import paymentPlan from "./money/payment-plan";
import personalGuaranty from "./money/personal-guaranty";
import promissoryNote from "./money/promissory-note";
import securityAgreement from "./money/security-agreement";
import stopContactLetter from "./money/stop-contact-letter";
import stopPaymentsLetter from "./money/stop-payments-letter";
import activityWaiver from "./nonprofits/activity-waiver";
import boardMemberAgreement from "./nonprofits/board-member-agreement";
import childProtectionPolicy from "./nonprofits/child-protection-policy";
import conflictOfInterestPolicy from "./nonprofits/conflict-of-interest-policy";
import donorReceipt from "./nonprofits/donor-receipt";
import eventSponsorship from "./nonprofits/event-sponsorship";
import facilityUseAgreement from "./nonprofits/facility-use-agreement";
import fiscalSponsorship from "./nonprofits/fiscal-sponsorship";
import giftAgreement from "./nonprofits/gift-agreement";
import grantAgreement from "./nonprofits/grant-agreement";
import nonprofitArticles from "./nonprofits/nonprofit-articles";
import nonprofitBylaws from "./nonprofits/nonprofit-bylaws";
import volunteerAgreement from "./nonprofits/volunteer-agreement";
import whistleblowerPolicy from "./nonprofits/whistleblower-policy";
import youthSportsConsent from "./nonprofits/youth-sports-consent";
import aestheticConsent from "./services-events/aesthetic-consent";
import autoRepairAuthorization from "./services-events/auto-repair-authorization";
import boatCharter from "./services-events/boat-charter";
import carRentalPrivate from "./services-events/car-rental-private";
import cateringContract from "./services-events/catering-contract";
import coachingAgreement from "./services-events/coaching-agreement";
import counselingConsent from "./services-events/counseling-consent";
import daycareAgreement from "./services-events/daycare-agreement";
import djContract from "./services-events/dj-contract";
import doulaAgreement from "./services-events/doula-agreement";
import droneServices from "./services-events/drone-services";
import eventServicesContract from "./services-events/event-services-contract";
import eventVendorAgreement from "./services-events/event-vendor-agreement";
import foodTruckEvent from "./services-events/food-truck-event";
import hairMakeupContract from "./services-events/hair-makeup-contract";
import handymanAgreement from "./services-events/handyman-agreement";
import houseCleaning from "./services-events/house-cleaning";
import landscapingContract from "./services-events/landscaping-contract";
import massageIntake from "./services-events/massage-intake";
import musicLessonsAgreement from "./services-events/music-lessons-agreement";
import ownerOperatorLease from "./services-events/owner-operator-lease";
import personalTraining from "./services-events/personal-training";
import poolService from "./services-events/pool-service";
import snowRemoval from "./services-events/snow-removal";
import tattooConsent from "./services-events/tattoo-consent";
import tutoringAgreement from "./services-events/tutoring-agreement";
import vehicleBillOfSale from "./services-events/vehicle-bill-of-sale";
import vehiclePaymentAgreement from "./services-events/vehicle-payment-agreement";
import vendingMachinePlacement from "./services-events/vending-machine-placement";
import venueRental from "./services-events/venue-rental";
import weddingPhotography from "./services-events/wedding-photography";
import weddingPlanner from "./services-events/wedding-planner";
import yogaClassWaiver from "./services-events/yoga-class-waiver";
import acceptableUsePolicy from "./software-ai/acceptable-use-policy";
import aiTrainingDataLicense from "./software-ai/ai-training-data-license";
import aiVendorTerms from "./software-ai/ai-vendor-terms";
import aiVoiceConsent from "./software-ai/ai-voice-consent";
import betaTestAgreement from "./software-ai/beta-test-agreement";
import businessAssociateAgreement from "./software-ai/business-associate-agreement";
import communityGuidelines from "./software-ai/community-guidelines";
import contributorAgreement from "./software-ai/contributor-agreement";
import dataBreachNotice from "./software-ai/data-breach-notice";
import dataProcessingAgreement from "./software-ai/data-processing-agreement";
import hackathonRules from "./software-ai/hackathon-rules";
import informationSecurityPolicy from "./software-ai/information-security-policy";
import pilotAgreement from "./software-ai/pilot-agreement";
import privacyPolicy from "./software-ai/privacy-policy";
import refundPolicy from "./software-ai/refund-policy";
import saasAgreement from "./software-ai/saas-agreement";
import serviceLevelAgreement from "./software-ai/service-level-agreement";
import softwareDevelopmentAgreement from "./software-ai/software-development-agreement";
import softwareLicense from "./software-ai/software-license";
import vulnerabilityDisclosurePolicy from "./software-ai/vulnerability-disclosure-policy";
import websiteTerms from "./software-ai/website-terms";
import t83bElection from "./start-ups/83b-election";
import advisorAgreement from "./start-ups/advisor-agreement";
import boardConsent from "./start-ups/board-consent";
import boardMinutes from "./start-ups/board-minutes";
import buySellAgreement from "./start-ups/buy-sell-agreement";
import certificateOfIncorporation from "./start-ups/certificate-of-incorporation";
import companyDissolution from "./start-ups/company-dissolution";
import convertibleNote from "./start-ups/convertible-note";
import corporateBylaws from "./start-ups/corporate-bylaws";
import diligenceRequestList from "./start-ups/diligence-request-list";
import directorIndemnification from "./start-ups/director-indemnification";
import founderStockPurchase from "./start-ups/founder-stock-purchase";
import foundersAgreement from "./start-ups/founders-agreement";
import incorporatorAction from "./start-ups/incorporator-action";
import initialBoardConsent from "./start-ups/initial-board-consent";
import investorRightsAgreement from "./start-ups/investor-rights-agreement";
import llcOperatingAgreement from "./start-ups/llc-operating-agreement";
import optionExerciseNotice from "./start-ups/option-exercise-notice";
import partnershipAgreement from "./start-ups/partnership-agreement";
import phantomStockPlan from "./start-ups/phantom-stock-plan";
import rsuAgreement from "./start-ups/rsu-agreement";
import safe from "./start-ups/safe";
import seedTermSheet from "./start-ups/seed-term-sheet";
import shareholdersAgreement from "./start-ups/shareholders-agreement";
import sideLetter from "./start-ups/side-letter";
import stockOptionGrant from "./start-ups/stock-option-grant";
import stockOptionPlan from "./start-ups/stock-option-plan";
import stockTransfer from "./start-ups/stock-transfer";
import stockWarrant from "./start-ups/stock-warrant";
import stockholderConsent from "./start-ups/stockholder-consent";
import technologyAssignment from "./start-ups/technology-assignment";
import affidavitOfHeirship from "./wills-health/affidavit-of-heirship";
import beneficiaryReceipt from "./wills-health/beneficiary-receipt";
import certificateOfTrust from "./wills-health/certificate-of-trust";
import codicil from "./wills-health/codicil";
import digitalAssets from "./wills-health/digital-assets";
import executorLetter from "./wills-health/executor-letter";
import funeralWishes from "./wills-health/funeral-wishes";
import healthCareProxy from "./wills-health/health-care-proxy";
import hipaaAuthorization from "./wills-health/hipaa-authorization";
import inheritanceDisclaimer from "./wills-health/inheritance-disclaimer";
import lastWill from "./wills-health/last-will";
import limitedPowerOfAttorney from "./wills-health/limited-power-of-attorney";
import livingTrust from "./wills-health/living-trust";
import petTrust from "./wills-health/pet-trust";
import powerOfAttorney from "./wills-health/power-of-attorney";
import revokePowerOfAttorney from "./wills-health/revoke-power-of-attorney";
import smallEstateAffidavit from "./wills-health/small-estate-affidavit";
import transferOnDeathDeed from "./wills-health/transfer-on-death-deed";

export interface Shelf {
  slug: string;
  /** What its tab says. */
  name: string;
  /** Its own page's heading; *stars* mark the words set in italics. */
  title: string;
  lead: string;
  groups: { name: string; texts: string[] }[];
  /** The questions its page opens with: a template by its address, and which of its own questions (0 is the first). */
  asks: [slug: string, question: number][];
}

export const SHELVES: Shelf[] = [
  {
    slug: "start-ups",
    name: "Start a company",
    title: "Papers for *starting* a company",
    lead: "From the founders’ first agreement to the first investor, in the order you’ll need them.",
    groups: [
      { name: "Founders", texts: [foundersAgreement, technologyAssignment, founderStockPurchase, t83bElection] },
      { name: "Setting it up", texts: [certificateOfIncorporation, incorporatorAction, corporateBylaws, initialBoardConsent, llcOperatingAgreement, partnershipAgreement] },
      { name: "Raising money", texts: [safe, convertibleNote, seedTermSheet, sideLetter, investorRightsAgreement, stockWarrant, diligenceRequestList] },
      { name: "Building the team", texts: [advisorAgreement, stockOptionPlan, stockOptionGrant, optionExerciseNotice, rsuAgreement, phantomStockPlan] },
      { name: "Running it", texts: [boardConsent, boardMinutes, stockholderConsent, directorIndemnification, shareholdersAgreement, buySellAgreement, stockTransfer, companyDissolution] },
    ],
    asks: [["founders-agreement", 0], ["technology-assignment", 1], ["safe", 0], ["founder-stock-purchase", 1], ["advisor-agreement", 0], ["partnership-agreement", 0], ["llc-operating-agreement", 1], ["company-dissolution", 0]],
  },
  {
    slug: "business",
    name: "Run a business",
    title: "Contracts for *running* a business",
    lead: "The agreements that come up every week: secrets, services, suppliers and partners.",
    groups: [
      { name: "Before you share or start", texts: [mutualNda, oneWayNda, nonCircumventionAgreement, letterOfIntent, memorandumOfUnderstanding] },
      { name: "Selling your services", texts: [masterServicesAgreement, statementOfWork, changeOrder, consultingAgreement, retainerAgreement] },
      { name: "Working with others", texts: [independentContractorAgreement, referralAgreement, affiliateAgreement, salesRepresentativeAgreement, jointVentureAgreement, coMarketingAgreement, indemnityAgreement] },
      { name: "Goods and equipment", texts: [purchaseAgreementGoods, purchaseOrder, distributionAgreement, manufacturingAgreement, equipmentRental, consignmentAgreement] },
      { name: "Buying or selling a business", texts: [assetPurchaseAgreement, stockPurchaseAgreement, membershipInterestPurchase, billOfSale, nonCompeteSaleOfBusiness] },
      { name: "Changing or ending a deal", texts: [contractAmendment, assignmentOfContract, noticeOfBreach, terminationLetter, settlementAgreement, mutualRelease, partnershipDissolution] },
    ],
    asks: [["one-way-nda", 0], ["letter-of-intent", 0], ["change-order", 0], ["independent-contractor-agreement", 2], ["purchase-agreement-goods", 0], ["asset-purchase-agreement", 0], ["bill-of-sale", 0], ["settlement-agreement", 0]],
  },
  {
    slug: "hiring",
    name: "Hire people",
    title: "Papers for *hiring* people",
    lead: "Offers, promises, policies and goodbyes, with the notices federal law asks for.",
    groups: [
      { name: "Making an offer", texts: [jobApplication, offerLetter, employmentAgreement, employeeConfidentialityAgreement, nonCompeteAgreement, commissionPlan, internshipAgreement] },
      { name: "Checking and onboarding", texts: [backgroundCheckDisclosure, adverseActionNotices, referenceRelease, remoteWorkAgreement, equipmentAgreement] },
      { name: "Policies", texts: [employeeHandbook, aiUsePolicy, antiHarassmentPolicy, socialMediaPolicy, expensePolicy] },
      { name: "When it isn’t working", texts: [writtenWarning, performanceImprovementPlan, terminationNotice, severanceAgreement, layoffNotice] },
      { name: "At home", texts: [nannyAgreement, caregiverAgreement] },
    ],
    asks: [["internship-agreement", 0], ["offer-letter", 1], ["non-compete-agreement", 0], ["ai-use-policy", 1], ["remote-work-agreement", 0], ["social-media-policy", 1], ["severance-agreement", 0], ["nanny-agreement", 0]],
  },
  {
    slug: "software-ai",
    name: "Software and AI",
    title: "Agreements for *software* and AI",
    lead: "What a product needs before its first customer, and before it learns from anyone’s data.",
    groups: [
      { name: "Selling software", texts: [saasAgreement, serviceLevelAgreement, softwareLicense, softwareDevelopmentAgreement, pilotAgreement, betaTestAgreement] },
      { name: "For your website or app", texts: [websiteTerms, privacyPolicy, refundPolicy, acceptableUsePolicy, communityGuidelines] },
      { name: "Data and AI", texts: [dataProcessingAgreement, businessAssociateAgreement, aiTrainingDataLicense, aiVoiceConsent, aiVendorTerms] },
      { name: "Security and open source", texts: [informationSecurityPolicy, dataBreachNotice, contributorAgreement, vulnerabilityDisclosurePolicy, hackathonRules] },
    ],
    asks: [["saas-agreement", 1], ["software-development-agreement", 1], ["service-level-agreement", 0], ["website-terms", 0], ["ai-training-data-license", 0], ["ai-vendor-terms", 1], ["beta-test-agreement", 1], ["hackathon-rules", 0]],
  },
  {
    slug: "creative",
    name: "Creative work",
    title: "Contracts for *creative* work",
    lead: "For people who make things, and the people who hire them.",
    groups: [
      { name: "Online and on camera", texts: [photographyContract, influencerAgreement, ugcLicense, socialMediaManagement, podcastGuestRelease, podcastCoHostAgreement, photoRelease, locationRelease, filmCrewAgreement] },
      { name: "Music", texts: [splitSheet, beatLicense, bandAgreement, recordingAgreement, livePerformanceAgreement, syncLicense, artistManagement] },
      { name: "Art, design and writing", texts: [artCommissionAgreement, galleryConsignment, logoDesignAgreement, websiteDesignAgreement, ghostwritingAgreement, muralAgreement, coAuthorAgreement, bookPublishingAgreement, optionAgreement] },
      { name: "Sport and games", texts: [nilAgreement, esportsPlayerAgreement, contestRules] },
    ],
    asks: [["influencer-agreement", 0], ["logo-design-agreement", 0], ["band-agreement", 0], ["beat-license", 2], ["split-sheet", 1], ["mural-agreement", 0], ["nil-agreement", 1], ["contest-rules", 0]],
  },
  {
    slug: "homes-land",
    name: "Homes and land",
    title: "Papers for *homes* and land",
    lead: "Rent it, share it, fix it, buy it or sell it.",
    groups: [
      { name: "Renting a home", texts: [rentalApplication, residentialLease, leadPaintDisclosure, petAddendum, monthToMonthLease, subleaseAgreement, roommateAgreement, moveInChecklist, leaseGuaranty, leaseRenewal, leaseTerminationAgreement] },
      { name: "Notices between landlord and tenant", texts: [lateRentNotice, leaseViolationNotice, noticeToVacate, securityDepositStatement, rentIncreaseNotice, landlordEntryNotice, rentReceipt] },
      { name: "Business space and short stays", texts: [commercialLease, commercialSublease, estoppelCertificate, boothRental, storageSpaceRental, parkingSpaceRental, shortTermRental, cohostAgreement] },
      { name: "Buying and selling", texts: [homePurchaseAgreement, purchaseCounteroffer, coOwnershipAgreement, leaseOption, quitclaimDeed, warrantyDeed, easementAgreement, fenceAgreement] },
      { name: "Building and repairs", texts: [homeImprovementContract, subcontractorAgreement, lienWaiver, constructionChangeOrder, propertyManagementAgreement] },
    ],
    asks: [["pet-addendum", 0], ["security-deposit-statement", 1], ["residential-lease", 2], ["home-purchase-agreement", 1], ["quitclaim-deed", 1], ["home-improvement-contract", 1], ["commercial-lease", 0], ["short-term-rental", 0]],
  },
  {
    slug: "family",
    name: "Family",
    title: "Papers for *families*",
    lead: "Promises between people who love each other, or used to.",
    groups: [
      { name: "Together", texts: [prenuptialAgreement, postnuptialAgreement, cohabitationAgreement] },
      { name: "Apart", texts: [separationAgreement, parentingPlan, petCustodyAgreement, childSupportModificationLetter] },
      { name: "Children", texts: [childTravelConsent, childMedicalConsent, temporaryGuardianship, grandparentCaregiverAgreement, babysittingAgreement] },
      { name: "Starting a family", texts: [knownDonorAgreement, nameChangePetition] },
    ],
    asks: [["prenuptial-agreement", 0], ["cohabitation-agreement", 0], ["separation-agreement", 0], ["parenting-plan", 1], ["child-support-modification-letter", 0], ["pet-custody-agreement", 0], ["grandparent-caregiver-agreement", 1], ["babysitting-agreement", 1]],
  },
  {
    slug: "wills-health",
    name: "Wills and health",
    title: "Wills and *health* papers",
    lead: "Who decides, who inherits, and what you’d want if you couldn’t say so.",
    groups: [
      { name: "If you die", texts: [lastWill, codicil, livingTrust, certificateOfTrust, petTrust, transferOnDeathDeed, funeralWishes] },
      { name: "If you can’t decide", texts: [powerOfAttorney, healthCareProxy, hipaaAuthorization, limitedPowerOfAttorney, revokePowerOfAttorney, digitalAssets] },
      { name: "After someone dies", texts: [executorLetter, smallEstateAffidavit, affidavitOfHeirship, inheritanceDisclaimer, beneficiaryReceipt] },
    ],
    asks: [["last-will", 3], ["living-trust", 1], ["power-of-attorney", 2], ["executor-letter", 0], ["small-estate-affidavit", 1], ["transfer-on-death-deed", 2], ["digital-assets", 1], ["pet-trust", 2]],
  },
  {
    slug: "court",
    name: "Court papers",
    title: "Papers for *court*",
    lead: "Captions, claims, answers and discovery, set the way federal courts expect them.",
    groups: [
      { name: "Starting and answering", texts: [federalComplaint, answer, debtLawsuitAnswer, noticeOfAppearance, noticeOfRemoval, corporateDisclosureStatement, proHacViceMotion, juryDemand, smallClaimsStatement] },
      { name: "Before and during", texts: [litigationHold, discoveryPlan, initialDisclosures, interrogatories, documentRequests, requestsForAdmission, depositionNotice, privilegeLog, protectiveOrder, discoveryLetter, subpoenaObjections, commonInterestAgreement] },
      { name: "Motions", texts: [motionToDismiss, motionForExtension, motionToCompel, motionForSummaryJudgment, motionInLimine, motionToSeal, proposedOrder, motionToWithdraw, setAsideDefault, noticeOfAppeal] },
      { name: "Proof and settlement", texts: [declaration, affidavit, tollingAgreement, offerOfJudgment, stipulationOfDismissal, arbitrationAgreement, mediationAgreement] },
    ],
    asks: [["small-claims-statement", 1], ["answer", 2], ["requests-for-admission", 0], ["privilege-log", 0], ["interrogatories", 1], ["document-requests", 0], ["jury-demand", 1], ["affidavit", 0]],
  },
  {
    slug: "law-office",
    name: "A lawyer’s office",
    title: "A lawyer’s *own* paperwork",
    lead: "The letters and agreements that protect a practice, from the first call to the closed file.",
    groups: [
      { name: "Taking someone on", texts: [engagementLetterHourly, flatFeeAgreement, contingencyFeeAgreement, limitedScopeAgreement, clientIntakeForm, declinationLetter, letterOfRepresentation] },
      { name: "Conflicts", texts: [conflictWaiver, jointRepresentationConsent, thirdPartyPayerLetter] },
      { name: "While it’s open", texts: [aiUseConsent, retainerReplenishmentLetter, settlementAuthorityLetter, coCounselAgreement, clientStatusLetter, expertWitnessAgreement, cardAuthorization, letterOfProtection] },
      { name: "Ending it", texts: [disengagementLetter, closingLetter, fileRetentionPolicy] },
      { name: "The firm itself", texts: [ofCounselAgreement, contractLawyerAgreement, successionPlan, firmAiPolicy] },
    ],
    asks: [["engagement-letter-hourly", 2], ["joint-representation-consent", 0], ["ai-use-consent", 1], ["settlement-authority-letter", 0], ["co-counsel-agreement", 1], ["contract-lawyer-agreement", 0], ["contingency-fee-agreement", 0], ["file-retention-policy", 1]],
  },
  {
    slug: "money",
    name: "Money and debt",
    title: "Papers about *money*",
    lead: "Lending it, borrowing it, getting it back, and fixing what’s wrong on your record.",
    groups: [
      { name: "Lending and borrowing", texts: [promissoryNote, familyLoanAgreement, securityAgreement, personalGuaranty, iou] },
      { name: "Getting paid", texts: [paymentPlan, demandForPayment, debtSettlementAgreement, paidInFullLetter] },
      { name: "When a collector calls", texts: [debtValidationLetter, stopContactLetter, creditDisputeLetter, billingErrorLetter, identityTheftLetter] },
      { name: "Banks and lenders", texts: [giftLetter, lenderHardshipLetter, bankFraudDispute, stopPaymentsLetter, goodwillLetter] },
    ],
    asks: [["iou", 0], ["family-loan-agreement", 0], ["demand-for-payment", 1], ["payment-plan", 1], ["personal-guaranty", 1], ["debt-validation-letter", 0], ["credit-dispute-letter", 0], ["identity-theft-letter", 1]],
  },
  {
    slug: "ideas-brands",
    name: "Ideas and brands",
    title: "Protecting *ideas* and brands",
    lead: "Own it, license it, and stop people who copy it.",
    groups: [
      { name: "Owning it", texts: [copyrightAssignment, trademarkAssignment, workForHireAgreement, inventionDisclosure] },
      { name: "Licensing it", texts: [trademarkLicense, copyrightLicense, patentLicense, franchiseStyleBrandLicense] },
      { name: "Stopping copies", texts: [dmcaTakedown, dmcaCounterNotice, trademarkCeaseAndDesist, copyrightCeaseAndDesist, trademarkCoexistence] },
    ],
    asks: [["copyright-assignment", 0], ["trademark-cease-and-desist", 2], ["copyright-cease-and-desist", 1], ["copyright-license", 1], ["patent-license", 2], ["invention-disclosure", 0], ["trademark-license", 0], ["dmca-takedown", 0]],
  },
  {
    slug: "immigration",
    name: "Immigration",
    title: "Letters for *immigration* cases",
    lead: "The supporting papers people are asked for, in the words officers look for.",
    groups: [
      { name: "From people who know you", texts: [characterLetter, relationshipAffidavit, hardshipLetter, invitationLetter, expertOpinionLetter] },
      { name: "For the file", texts: [translationCertificate, employmentVerificationLetter, filingCoverLetter, immigrationRecordsRequest, personalDeclaration] },
    ],
    asks: [["personal-declaration", 0], ["character-letter", 1], ["invitation-letter", 1], ["translation-certificate", 0], ["filing-cover-letter", 0], ["hardship-letter", 0], ["employment-verification-letter", 1], ["immigration-records-request", 0]],
  },
  {
    slug: "services-events",
    name: "Services and events",
    title: "Contracts for *services* and events",
    lead: "Weddings, tattoos, tutors, trucks: the jobs that usually run on a handshake.",
    groups: [
      { name: "Weddings and parties", texts: [weddingPhotography, weddingPlanner, cateringContract, djContract, venueRental, hairMakeupContract, eventServicesContract, eventVendorAgreement] },
      { name: "Body and wellness", texts: [tattooConsent, aestheticConsent, personalTraining, massageIntake, yogaClassWaiver, doulaAgreement, counselingConsent] },
      { name: "Home and garden", texts: [houseCleaning, landscapingContract, snowRemoval, handymanAgreement, poolService] },
      { name: "Teaching and care", texts: [tutoringAgreement, daycareAgreement, musicLessonsAgreement, coachingAgreement] },
      { name: "Cars, boats and machines", texts: [vehicleBillOfSale, vehiclePaymentAgreement, autoRepairAuthorization, carRentalPrivate, boatCharter, droneServices, vendingMachinePlacement, foodTruckEvent, ownerOperatorLease] },
    ],
    asks: [["wedding-photography", 0], ["catering-contract", 1], ["tattoo-consent", 1], ["handyman-agreement", 1], ["daycare-agreement", 1], ["snow-removal", 1], ["auto-repair-authorization", 0], ["drone-services", 0]],
  },
  {
    slug: "animals-outdoors",
    name: "Animals and outdoors",
    title: "Contracts for *animals* and the outdoors",
    lead: "Horses, puppies, bees, hay and hunting land, which most form books forget.",
    groups: [
      { name: "Pets", texts: [puppySale, petAdoption, dogWalking, petSitting, dogBoardingAgreement, dogGroomingRelease, dogTrainingAgreement, studService] },
      { name: "Horses", texts: [horseBoarding, horseLease, horseSale, ridingLessonRelease] },
      { name: "Farm and field", texts: [livestockSale, beehivePlacement, grazingLease, farmShare, farmlandLease, haySale, mapleTapping] },
      { name: "Land for a season", texts: [huntingLease, fishingAccess, firewoodTimberSale] },
    ],
    asks: [["puppy-sale", 0], ["pet-adoption", 0], ["horse-lease", 1], ["beehive-placement", 0], ["farm-share", 0], ["firewood-timber-sale", 0], ["dog-walking", 0], ["fishing-access", 0]],
  },
  {
    slug: "letters",
    name: "Letters that work",
    title: "Letters that *get* things done",
    lead: "Short, firm and polite, with the rule that makes the other side answer.",
    groups: [
      { name: "Landlords and neighbors", texts: [depositDemand, repairRequest, militaryLeaseTermination, assistanceAnimalRequest, hoaDisputeLetter, noiseComplaintLetter] },
      { name: "Work", texts: [wageDemand, accommodationRequest, familyLeaveRequest, resignationLetter, personnelFileRequest, workplaceComplaint, workInjuryNotice, unemploymentAppeal] },
      { name: "Insurance, injuries and medical bills", texts: [insuranceAppeal, itemizedBillRequest, medicalBillDispute, medicalRecordsRequest, claimNoticeLetter, insuranceClaimDispute, injuryDemandLetter] },
      { name: "Companies that won’t listen", texts: [lemonLawLetter, cancelMembership, arbitrationOptOut, refundDemand, contractorDemand, timeshareCancellation, robocallLetter] },
      { name: "Government, schools and courts", texts: [foiaRequest, publicRecordsRequest, irsPenaltyLetter, parkingTicketAppeal, propertyTaxAppeal, specialEducationRequest, juryDutyLetter] },
      { name: "Personal letters", texts: [ceaseDesistLetter, authorizationLetter, residencyLetter, characterReferenceCourt, endLawyerLetter] },
    ],
    asks: [["repair-request", 1], ["wage-demand", 0], ["refund-demand", 0], ["cancel-membership", 0], ["medical-records-request", 0], ["claim-notice-letter", 1], ["contractor-demand", 0], ["foia-request", 1]],
  },
  {
    slug: "nonprofits",
    name: "Nonprofits and clubs",
    title: "Papers for *nonprofits* and clubs",
    lead: "Boards, donors, volunteers and the youth soccer league.",
    groups: [
      { name: "Setting one up", texts: [nonprofitBylaws, nonprofitArticles, conflictOfInterestPolicy, boardMemberAgreement, whistleblowerPolicy] },
      { name: "Donors and money", texts: [donorReceipt, giftAgreement, grantAgreement, fiscalSponsorship, eventSponsorship] },
      { name: "Volunteers and events", texts: [volunteerAgreement, childProtectionPolicy, activityWaiver, facilityUseAgreement, youthSportsConsent] },
    ],
    asks: [["nonprofit-articles", 0], ["nonprofit-bylaws", 1], ["board-member-agreement", 1], ["donor-receipt", 2], ["gift-agreement", 0], ["conflict-of-interest-policy", 1], ["volunteer-agreement", 1], ["activity-waiver", 1]],
  },
];
