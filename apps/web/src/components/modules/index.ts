import type { ComponentType } from "react";
import { AgentsScreen } from "./agents-screen";
import { AgreementsScreen } from "./agreements-screen";
import { CalendarScreen } from "./calendar-screen";
import { DocumentsScreen } from "./documents-screen";
import { EmailScreen } from "./email-screen";
import { InvoicingScreen } from "./invoicing-screen";
import { MeetingsScreen } from "./meetings-screen";
import { MessagesScreen } from "./messages-screen";
import { ReviewTablesScreen } from "./review-tables-screen";
import { TemplatesScreen } from "./templates-screen";

/**
 * The shown screens for planned modules, by sidebar slug. Each shows the module's planned layout with
 * sample data under the Preview banner; nothing on them saves, sends or navigates. A phase that builds
 * a module replaces its entry with the real screen.
 */
export const MODULE_SCREENS: Record<string, ComponentType> = {
  documents: DocumentsScreen,
  templates: TemplatesScreen,
  agents: AgentsScreen,
  "review-tables": ReviewTablesScreen,
  agreements: AgreementsScreen,
  invoicing: InvoicingScreen,
  calendar: CalendarScreen,
  email: EmailScreen,
  messages: MessagesScreen,
  meetings: MeetingsScreen,
};

export { NOT_BUILT, PREVIEW_TEXT, PreviewBanner } from "./shared";
