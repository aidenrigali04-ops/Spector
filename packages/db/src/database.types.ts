export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      activities: {
        Row: {
          body: string
          client_id: string | null
          created_at: string
          created_by: string
          deleted_at: string | null
          direction: string | null
          duration_minutes: number | null
          id: string
          kind: Database["public"]["Enums"]["activity_kind"]
          matter_id: string | null
          mentions: string[]
          occurred_at: string
          outcome: string | null
          person_id: string | null
          title: string | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          body?: string
          client_id?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: string | null
          direction?: string | null
          duration_minutes?: number | null
          id?: string
          kind: Database["public"]["Enums"]["activity_kind"]
          matter_id?: string | null
          mentions?: string[]
          occurred_at?: string
          outcome?: string | null
          person_id?: string | null
          title?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          body?: string
          client_id?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: string | null
          direction?: string | null
          duration_minutes?: number | null
          id?: string
          kind?: Database["public"]["Enums"]["activity_kind"]
          matter_id?: string | null
          mentions?: string[]
          occurred_at?: string
          outcome?: string | null
          person_id?: string | null
          title?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "activities_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "client_index"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "activities_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "client_records"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "activities_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "activities_matter_id_workspace_id_fkey"
            columns: ["matter_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "matter_index"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "activities_matter_id_workspace_id_fkey"
            columns: ["matter_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "matters"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "activities_person_id_workspace_id_fkey"
            columns: ["person_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "activities_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_runs: {
        Row: {
          attempts: Json
          cache_read_tokens: number
          cache_write_tokens: number
          cost_usd: number
          created_at: string
          effort: string
          error: string | null
          feature: string
          fell_back: boolean
          id: string
          input_tokens: number
          latency_ms: number
          matter_id: string | null
          model: string
          output: Json | null
          output_tokens: number
          recording: string | null
          request: string
          requested_model: string
          source: Database["public"]["Enums"]["ai_run_source"]
          status: Database["public"]["Enums"]["ai_run_status"]
          thinking_tokens: number
          user_id: string
          user_label: string
          workspace_id: string
        }
        Insert: {
          attempts?: Json
          cache_read_tokens?: number
          cache_write_tokens?: number
          cost_usd?: number
          created_at?: string
          effort: string
          error?: string | null
          feature: string
          fell_back?: boolean
          id?: string
          input_tokens?: number
          latency_ms: number
          matter_id?: string | null
          model: string
          output?: Json | null
          output_tokens?: number
          recording?: string | null
          request: string
          requested_model: string
          source: Database["public"]["Enums"]["ai_run_source"]
          status: Database["public"]["Enums"]["ai_run_status"]
          thinking_tokens?: number
          user_id: string
          user_label: string
          workspace_id: string
        }
        Update: {
          attempts?: Json
          cache_read_tokens?: number
          cache_write_tokens?: number
          cost_usd?: number
          created_at?: string
          effort?: string
          error?: string | null
          feature?: string
          fell_back?: boolean
          id?: string
          input_tokens?: number
          latency_ms?: number
          matter_id?: string | null
          model?: string
          output?: Json | null
          output_tokens?: number
          recording?: string | null
          request?: string
          requested_model?: string
          source?: Database["public"]["Enums"]["ai_run_source"]
          status?: Database["public"]["Enums"]["ai_run_status"]
          thinking_tokens?: number
          user_id?: string
          user_label?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_runs_matter_id_workspace_id_fkey"
            columns: ["matter_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "matter_index"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "ai_runs_matter_id_workspace_id_fkey"
            columns: ["matter_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "matters"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "ai_runs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_events: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string | null
          actor_label: string
          created_at: string
          details: Json
          id: number
          ip: unknown
          summary: string
          target_id: string | null
          target_type: string | null
          user_agent: string | null
          workspace_id: string
        }
        Insert: {
          action: string
          actor_email?: string | null
          actor_id?: string | null
          actor_label: string
          created_at?: string
          details?: Json
          id?: never
          ip?: unknown
          summary: string
          target_id?: string | null
          target_type?: string | null
          user_agent?: string | null
          workspace_id: string
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string | null
          actor_label?: string
          created_at?: string
          details?: Json
          id?: never
          ip?: unknown
          summary?: string
          target_id?: string | null
          target_type?: string | null
          user_agent?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      check_results: {
        Row: {
          citation_id: string
          created_at: string
          diff: string | null
          evidence_passage_id: string | null
          evidence_text: string | null
          id: string
          kind: Database["public"]["Enums"]["check_kind"]
          outcome: Database["public"]["Enums"]["check_outcome"]
          performed_by: Database["public"]["Enums"]["check_performer"]
          reason: string
          workspace_id: string
        }
        Insert: {
          citation_id: string
          created_at?: string
          diff?: string | null
          evidence_passage_id?: string | null
          evidence_text?: string | null
          id?: string
          kind: Database["public"]["Enums"]["check_kind"]
          outcome: Database["public"]["Enums"]["check_outcome"]
          performed_by: Database["public"]["Enums"]["check_performer"]
          reason: string
          workspace_id: string
        }
        Update: {
          citation_id?: string
          created_at?: string
          diff?: string | null
          evidence_passage_id?: string | null
          evidence_text?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["check_kind"]
          outcome?: Database["public"]["Enums"]["check_outcome"]
          performed_by?: Database["public"]["Enums"]["check_performer"]
          reason?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "check_results_citation_id_fkey"
            columns: ["citation_id"]
            isOneToOne: false
            referencedRelation: "citations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "check_results_evidence_passage_id_fkey"
            columns: ["evidence_passage_id"]
            isOneToOne: false
            referencedRelation: "passages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "check_results_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      citations: {
        Row: {
          badge: Database["public"]["Enums"]["badge"] | null
          badge_reasons: string[]
          case_name: string | null
          court: string | null
          created_at: string
          id: string
          page: string | null
          pin_cite: string | null
          proposition: string | null
          quoted_text: string | null
          raw_text: string
          reporter: string | null
          run_id: string
          source_id: string | null
          span_end: number | null
          span_start: number | null
          volume: string | null
          workspace_id: string
          year: string | null
        }
        Insert: {
          badge?: Database["public"]["Enums"]["badge"] | null
          badge_reasons?: string[]
          case_name?: string | null
          court?: string | null
          created_at?: string
          id?: string
          page?: string | null
          pin_cite?: string | null
          proposition?: string | null
          quoted_text?: string | null
          raw_text: string
          reporter?: string | null
          run_id: string
          source_id?: string | null
          span_end?: number | null
          span_start?: number | null
          volume?: string | null
          workspace_id: string
          year?: string | null
        }
        Update: {
          badge?: Database["public"]["Enums"]["badge"] | null
          badge_reasons?: string[]
          case_name?: string | null
          court?: string | null
          created_at?: string
          id?: string
          page?: string | null
          pin_cite?: string | null
          proposition?: string | null
          quoted_text?: string | null
          raw_text?: string
          reporter?: string | null
          run_id?: string
          source_id?: string | null
          span_end?: number | null
          span_start?: number | null
          volume?: string | null
          workspace_id?: string
          year?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "citations_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "verification_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "citations_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "citations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      clients: {
        Row: {
          address: string | null
          ai_consent: boolean | null
          client_since: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          domain: string | null
          email: string | null
          id: string
          industry: string | null
          kind: Database["public"]["Enums"]["client_kind"]
          last_activity_at: string | null
          name: string
          name_folded: string | null
          originating_id: string | null
          phone: string | null
          practice_area: string | null
          properties: Json
          responsible_id: string | null
          search_text: string | null
          source: string | null
          status: Database["public"]["Enums"]["client_status"]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          address?: string | null
          ai_consent?: boolean | null
          client_since?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          domain?: string | null
          email?: string | null
          id?: string
          industry?: string | null
          kind: Database["public"]["Enums"]["client_kind"]
          last_activity_at?: string | null
          name: string
          name_folded?: string | null
          originating_id?: string | null
          phone?: string | null
          practice_area?: string | null
          properties?: Json
          responsible_id?: string | null
          search_text?: string | null
          source?: string | null
          status?: Database["public"]["Enums"]["client_status"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          address?: string | null
          ai_consent?: boolean | null
          client_since?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          domain?: string | null
          email?: string | null
          id?: string
          industry?: string | null
          kind?: Database["public"]["Enums"]["client_kind"]
          last_activity_at?: string | null
          name?: string
          name_folded?: string | null
          originating_id?: string | null
          phone?: string | null
          practice_area?: string | null
          properties?: Json
          responsible_id?: string | null
          search_text?: string | null
          source?: string | null
          status?: Database["public"]["Enums"]["client_status"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "clients_originating_member"
            columns: ["workspace_id", "originating_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["workspace_id", "user_id"]
          },
          {
            foreignKeyName: "clients_responsible_member"
            columns: ["workspace_id", "responsible_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["workspace_id", "user_id"]
          },
          {
            foreignKeyName: "clients_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          created_at: string
          created_by: string
          id: string
          mode: Database["public"]["Enums"]["study_mode"]
          space_id: string | null
          specter_model: string
          title: string | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string
          id?: string
          mode?: Database["public"]["Enums"]["study_mode"]
          space_id?: string | null
          specter_model?: string
          title?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          mode?: Database["public"]["Enums"]["study_mode"]
          space_id?: string | null
          specter_model?: string
          title?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      follows: {
        Row: {
          created_at: string
          object: string
          record_id: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          object: string
          record_id: string
          user_id?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          object?: string
          record_id?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "follows_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "follows_workspace_id_user_id_fkey"
            columns: ["workspace_id", "user_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["workspace_id", "user_id"]
          },
        ]
      }
      mail_messages: {
        Row: {
          body_text: string
          cc_addresses: string[]
          created_at: string
          direction: string
          from_address: string
          from_name: string | null
          id: string
          sent_at: string
          thread_id: string
          to_addresses: string[]
          workspace_id: string
        }
        Insert: {
          body_text: string
          cc_addresses?: string[]
          created_at?: string
          direction: string
          from_address: string
          from_name?: string | null
          id?: string
          sent_at: string
          thread_id: string
          to_addresses?: string[]
          workspace_id: string
        }
        Update: {
          body_text?: string
          cc_addresses?: string[]
          created_at?: string
          direction?: string
          from_address?: string
          from_name?: string | null
          id?: string
          sent_at?: string
          thread_id?: string
          to_addresses?: string[]
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mail_messages_thread_id_workspace_id_fkey"
            columns: ["thread_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "mail_threads"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      mail_threads: {
        Row: {
          client_id: string | null
          created_at: string
          id: string
          last_message_at: string
          mailbox_id: string
          matter_id: string | null
          subject: string
          workspace_id: string
        }
        Insert: {
          client_id?: string | null
          created_at?: string
          id?: string
          last_message_at: string
          mailbox_id: string
          matter_id?: string | null
          subject: string
          workspace_id: string
        }
        Update: {
          client_id?: string | null
          created_at?: string
          id?: string
          last_message_at?: string
          mailbox_id?: string
          matter_id?: string | null
          subject?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mail_threads_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "client_index"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "mail_threads_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "client_records"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "mail_threads_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "mail_threads_mailbox_id_workspace_id_fkey"
            columns: ["mailbox_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "mailboxes"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "mail_threads_matter_id_workspace_id_fkey"
            columns: ["matter_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "matter_index"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "mail_threads_matter_id_workspace_id_fkey"
            columns: ["matter_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "matters"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      mailboxes: {
        Row: {
          address: string
          created_at: string
          id: string
          owner_id: string
          provider: string
          workspace_id: string
        }
        Insert: {
          address: string
          created_at?: string
          id?: string
          owner_id: string
          provider?: string
          workspace_id: string
        }
        Update: {
          address?: string
          created_at?: string
          id?: string
          owner_id?: string
          provider?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mailboxes_workspace_id_owner_id_fkey"
            columns: ["workspace_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["workspace_id", "user_id"]
          },
        ]
      }
      matter_parties: {
        Row: {
          client_id: string | null
          created_at: string
          created_by: string | null
          id: string
          matter_id: string
          note: string | null
          organization: string | null
          organization_folded: string | null
          person_id: string | null
          role: Database["public"]["Enums"]["party_role"]
          workspace_id: string
        }
        Insert: {
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          matter_id: string
          note?: string | null
          organization?: string | null
          organization_folded?: string | null
          person_id?: string | null
          role: Database["public"]["Enums"]["party_role"]
          workspace_id: string
        }
        Update: {
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          matter_id?: string
          note?: string | null
          organization?: string | null
          organization_folded?: string | null
          person_id?: string | null
          role?: Database["public"]["Enums"]["party_role"]
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "matter_parties_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "client_index"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "matter_parties_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "client_records"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "matter_parties_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "matter_parties_matter_id_workspace_id_fkey"
            columns: ["matter_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "matter_index"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "matter_parties_matter_id_workspace_id_fkey"
            columns: ["matter_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "matters"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "matter_parties_person_id_workspace_id_fkey"
            columns: ["person_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "matter_parties_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      matters: {
        Row: {
          client_id: string
          closed_on: string | null
          conflicts_checked_at: string | null
          conflicts_hits: Json
          conflicts_status: Database["public"]["Enums"]["conflicts_status"]
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          engagement_status: Database["public"]["Enums"]["engagement_status"]
          fee_terms: Database["public"]["Enums"]["fee_terms"] | null
          id: string
          intake_entered_at: string
          intake_stage_id: string
          jurisdiction: string | null
          lead_id: string | null
          name: string
          name_folded: string | null
          number: string
          opened_on: string | null
          originating_id: string | null
          practice_area: string | null
          search_text: string | null
          status: Database["public"]["Enums"]["matter_status"]
          updated_at: string
          work_entered_at: string | null
          work_stage_id: string | null
          workspace_id: string
        }
        Insert: {
          client_id: string
          closed_on?: string | null
          conflicts_checked_at?: string | null
          conflicts_hits?: Json
          conflicts_status?: Database["public"]["Enums"]["conflicts_status"]
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          engagement_status?: Database["public"]["Enums"]["engagement_status"]
          fee_terms?: Database["public"]["Enums"]["fee_terms"] | null
          id?: string
          intake_entered_at?: string
          intake_stage_id?: string
          jurisdiction?: string | null
          lead_id?: string | null
          name: string
          name_folded?: string | null
          number: string
          opened_on?: string | null
          originating_id?: string | null
          practice_area?: string | null
          search_text?: string | null
          status?: Database["public"]["Enums"]["matter_status"]
          updated_at?: string
          work_entered_at?: string | null
          work_stage_id?: string | null
          workspace_id: string
        }
        Update: {
          client_id?: string
          closed_on?: string | null
          conflicts_checked_at?: string | null
          conflicts_hits?: Json
          conflicts_status?: Database["public"]["Enums"]["conflicts_status"]
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          engagement_status?: Database["public"]["Enums"]["engagement_status"]
          fee_terms?: Database["public"]["Enums"]["fee_terms"] | null
          id?: string
          intake_entered_at?: string
          intake_stage_id?: string
          jurisdiction?: string | null
          lead_id?: string | null
          name?: string
          name_folded?: string | null
          number?: string
          opened_on?: string | null
          originating_id?: string | null
          practice_area?: string | null
          search_text?: string | null
          status?: Database["public"]["Enums"]["matter_status"]
          updated_at?: string
          work_entered_at?: string | null
          work_stage_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "matters_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "client_index"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "matters_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "client_records"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "matters_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "matters_intake_stage_fkey"
            columns: ["intake_stage_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "pipeline_stages"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "matters_originating_member"
            columns: ["workspace_id", "originating_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["workspace_id", "user_id"]
          },
          {
            foreignKeyName: "matters_work_stage_fkey"
            columns: ["work_stage_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "pipeline_stages"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "matters_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matters_workspace_id_lead_id_fkey"
            columns: ["workspace_id", "lead_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["workspace_id", "user_id"]
          },
        ]
      }
      messages: {
        Row: {
          content: Json
          conversation_id: string
          created_at: string
          created_by: string | null
          id: string
          parent_id: string | null
          role: Database["public"]["Enums"]["message_role"]
          run_id: string | null
          specter_model: string | null
          workspace_id: string
        }
        Insert: {
          content: Json
          conversation_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          parent_id?: string | null
          role: Database["public"]["Enums"]["message_role"]
          run_id?: string | null
          specter_model?: string | null
          workspace_id: string
        }
        Update: {
          content?: Json
          conversation_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          parent_id?: string | null
          role?: Database["public"]["Enums"]["message_role"]
          run_id?: string | null
          specter_model?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      passages: {
        Row: {
          id: string
          ordinal: number
          page: number | null
          paragraph: number | null
          source_id: string
          text: string
        }
        Insert: {
          id?: string
          ordinal: number
          page?: number | null
          paragraph?: number | null
          source_id: string
          text: string
        }
        Update: {
          id?: string
          ordinal?: number
          page?: number | null
          paragraph?: number | null
          source_id?: string
          text?: string
        }
        Relationships: [
          {
            foreignKeyName: "passages_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      people: {
        Row: {
          client_id: string | null
          client_roles: string[]
          company: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          email: string | null
          first_name: string
          id: string
          last_activity_at: string | null
          last_name: string | null
          name_folded: string | null
          phone: string | null
          properties: Json
          search_text: string | null
          title: string | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          client_id?: string | null
          client_roles?: string[]
          company?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          email?: string | null
          first_name: string
          id?: string
          last_activity_at?: string | null
          last_name?: string | null
          name_folded?: string | null
          phone?: string | null
          properties?: Json
          search_text?: string | null
          title?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          client_id?: string | null
          client_roles?: string[]
          company?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          email?: string | null
          first_name?: string
          id?: string
          last_activity_at?: string | null
          last_name?: string | null
          name_folded?: string | null
          phone?: string | null
          properties?: Json
          search_text?: string | null
          title?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "people_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "client_index"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "people_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "client_records"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "people_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "people_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      pipeline_stages: {
        Row: {
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["stage_kind"]
          name: string
          pipeline_id: string
          position: number
          required: string[]
          stalled_after_days: number | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["stage_kind"]
          name: string
          pipeline_id: string
          position: number
          required?: string[]
          stalled_after_days?: number | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["stage_kind"]
          name?: string
          pipeline_id?: string
          position?: number
          required?: string[]
          stalled_after_days?: number | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pipeline_stages_pipeline_id_workspace_id_fkey"
            columns: ["pipeline_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "pipelines"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      pipelines: {
        Row: {
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["pipeline_kind"]
          name: string
          position: number
          practice_area: string | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          kind: Database["public"]["Enums"]["pipeline_kind"]
          name: string
          position: number
          practice_area?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["pipeline_kind"]
          name?: string
          position?: number
          practice_area?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pipelines_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          default_mode: Database["public"]["Enums"]["study_mode"]
          display_name: string | null
          email: string | null
          id: string
          persona: Database["public"]["Enums"]["persona"]
          title: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          default_mode?: Database["public"]["Enums"]["study_mode"]
          display_name?: string | null
          email?: string | null
          id: string
          persona?: Database["public"]["Enums"]["persona"]
          title?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          default_mode?: Database["public"]["Enums"]["study_mode"]
          display_name?: string | null
          email?: string | null
          id?: string
          persona?: Database["public"]["Enums"]["persona"]
          title?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      property_changes: {
        Row: {
          changed_at: string
          changed_by: string | null
          changed_by_name: string | null
          id: number
          new_value: Json | null
          object: string
          old_value: Json | null
          property: string
          record_id: string
          source: string
          workspace_id: string
        }
        Insert: {
          changed_at?: string
          changed_by?: string | null
          changed_by_name?: string | null
          id?: never
          new_value?: Json | null
          object: string
          old_value?: Json | null
          property: string
          record_id: string
          source?: string
          workspace_id: string
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          changed_by_name?: string | null
          id?: never
          new_value?: Json | null
          object?: string
          old_value?: Json | null
          property?: string
          record_id?: string
          source?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_changes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      record_pins: {
        Row: {
          activity_id: string
          object: string
          pinned_at: string
          pinned_by: string
          record_id: string
          workspace_id: string
        }
        Insert: {
          activity_id: string
          object: string
          pinned_at?: string
          pinned_by?: string
          record_id: string
          workspace_id: string
        }
        Update: {
          activity_id?: string
          object?: string
          pinned_at?: string
          pinned_by?: string
          record_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "record_pins_activity_id_workspace_id_fkey"
            columns: ["activity_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "record_pins_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      run_events: {
        Row: {
          created_at: string
          id: number
          payload: Json
          run_id: string
          seq: number
          type: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          id?: never
          payload: Json
          run_id: string
          seq: number
          type: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: never
          payload?: Json
          run_id?: string
          seq?: number
          type?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "run_events_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "verification_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "run_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      sources: {
        Row: {
          case_name: string | null
          citation: string | null
          content_sha256: string | null
          court: string | null
          decided_on: string | null
          external_id: string
          fetched_at: string
          id: string
          jurisdiction: string | null
          kind: Database["public"]["Enums"]["source_kind"]
          provider: string
          text: string | null
          url: string | null
        }
        Insert: {
          case_name?: string | null
          citation?: string | null
          content_sha256?: string | null
          court?: string | null
          decided_on?: string | null
          external_id: string
          fetched_at?: string
          id?: string
          jurisdiction?: string | null
          kind: Database["public"]["Enums"]["source_kind"]
          provider: string
          text?: string | null
          url?: string | null
        }
        Update: {
          case_name?: string | null
          citation?: string | null
          content_sha256?: string | null
          court?: string | null
          decided_on?: string | null
          external_id?: string
          fetched_at?: string
          id?: string
          jurisdiction?: string | null
          kind?: Database["public"]["Enums"]["source_kind"]
          provider?: string
          text?: string | null
          url?: string | null
        }
        Relationships: []
      }
      spaces: {
        Row: {
          archived_at: string | null
          created_at: string
          created_by: string
          id: string
          jurisdiction: string | null
          kind: Database["public"]["Enums"]["space_kind"]
          name: string
          workspace_id: string
        }
        Insert: {
          archived_at?: string | null
          created_at?: string
          created_by?: string
          id?: string
          jurisdiction?: string | null
          kind: Database["public"]["Enums"]["space_kind"]
          name: string
          workspace_id: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          created_by?: string
          id?: string
          jurisdiction?: string | null
          kind?: Database["public"]["Enums"]["space_kind"]
          name?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "spaces_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          assignee_id: string
          client_id: string | null
          completed_at: string | null
          completed_by: string | null
          created_at: string
          created_by: string
          deleted_at: string | null
          due_at: string | null
          id: string
          matter_id: string | null
          notes: string | null
          person_id: string | null
          remind_at: string | null
          title: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          assignee_id?: string
          client_id?: string | null
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: string | null
          due_at?: string | null
          id?: string
          matter_id?: string | null
          notes?: string | null
          person_id?: string | null
          remind_at?: string | null
          title: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          assignee_id?: string
          client_id?: string | null
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: string | null
          due_at?: string | null
          id?: string
          matter_id?: string | null
          notes?: string | null
          person_id?: string | null
          remind_at?: string | null
          title?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "client_index"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "tasks_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "client_records"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "tasks_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "tasks_matter_id_workspace_id_fkey"
            columns: ["matter_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "matter_index"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "tasks_matter_id_workspace_id_fkey"
            columns: ["matter_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "matters"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "tasks_person_id_workspace_id_fkey"
            columns: ["person_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "tasks_workspace_id_assignee_id_fkey"
            columns: ["workspace_id", "assignee_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["workspace_id", "user_id"]
          },
          {
            foreignKeyName: "tasks_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      verification_runs: {
        Row: {
          completed_at: string | null
          created_by: string
          document_name: string | null
          id: string
          space_id: string | null
          specter_model: string
          started_at: string
          status: Database["public"]["Enums"]["run_status"]
          summary: Json | null
          task: string
          workspace_id: string
        }
        Insert: {
          completed_at?: string | null
          created_by?: string
          document_name?: string | null
          id?: string
          space_id?: string | null
          specter_model: string
          started_at?: string
          status?: Database["public"]["Enums"]["run_status"]
          summary?: Json | null
          task: string
          workspace_id: string
        }
        Update: {
          completed_at?: string | null
          created_by?: string
          document_name?: string | null
          id?: string
          space_id?: string | null
          specter_model?: string
          started_at?: string
          status?: Database["public"]["Enums"]["run_status"]
          summary?: Json | null
          task?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "verification_runs_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verification_runs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_members: {
        Row: {
          created_at: string
          role: Database["public"]["Enums"]["member_role"]
          user_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          role?: Database["public"]["Enums"]["member_role"]
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          role?: Database["public"]["Enums"]["member_role"]
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_members_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          created_at: string
          created_by: string
          id: string
          kind: Database["public"]["Enums"]["workspace_kind"]
          name: string
          timezone: string
        }
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          kind: Database["public"]["Enums"]["workspace_kind"]
          name: string
          timezone?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          kind?: Database["public"]["Enums"]["workspace_kind"]
          name?: string
          timezone?: string
        }
        Relationships: []
      }
    }
    Views: {
      client_index: {
        Row: {
          address: string | null
          ai_consent: boolean | null
          client_since: string | null
          created_at: string | null
          domain: string | null
          email: string | null
          id: string | null
          industry: string | null
          intake_matters: number | null
          kind: Database["public"]["Enums"]["client_kind"] | null
          last_activity_at: string | null
          matter_numbers: string | null
          name: string | null
          open_matters: number | null
          originating_id: string | null
          originating_name: string | null
          overdue_tasks: number | null
          phone: string | null
          practice_area: string | null
          properties: Json | null
          responsible_id: string | null
          responsible_name: string | null
          search_text: string | null
          sort_name: string | null
          source: string | null
          stalled_matters: number | null
          status: Database["public"]["Enums"]["client_status"] | null
          unanswered_emails: number | null
          updated_at: string | null
          workspace_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clients_originating_member"
            columns: ["workspace_id", "originating_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["workspace_id", "user_id"]
          },
          {
            foreignKeyName: "clients_responsible_member"
            columns: ["workspace_id", "responsible_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["workspace_id", "user_id"]
          },
          {
            foreignKeyName: "clients_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_records: {
        Row: {
          address: string | null
          ai_consent: boolean | null
          client_since: string | null
          created_at: string | null
          deleted_at: string | null
          deleted_by: string | null
          deleted_by_name: string | null
          domain: string | null
          email: string | null
          id: string | null
          industry: string | null
          intake_matters: number | null
          kind: Database["public"]["Enums"]["client_kind"] | null
          last_activity_at: string | null
          matter_numbers: string | null
          name: string | null
          open_matters: number | null
          originating_id: string | null
          originating_name: string | null
          overdue_tasks: number | null
          phone: string | null
          practice_area: string | null
          properties: Json | null
          responsible_id: string | null
          responsible_name: string | null
          search_text: string | null
          sort_name: string | null
          source: string | null
          stalled_matters: number | null
          status: Database["public"]["Enums"]["client_status"] | null
          unanswered_emails: number | null
          updated_at: string | null
          workspace_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clients_originating_member"
            columns: ["workspace_id", "originating_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["workspace_id", "user_id"]
          },
          {
            foreignKeyName: "clients_responsible_member"
            columns: ["workspace_id", "responsible_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["workspace_id", "user_id"]
          },
          {
            foreignKeyName: "clients_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      deleted_records: {
        Row: {
          deleted_at: string | null
          deleted_by_name: string | null
          id: string | null
          name: string | null
          object: string | null
          purge_after: string | null
          workspace_id: string | null
        }
        Relationships: []
      }
      matter_index: {
        Row: {
          client_id: string | null
          client_kind: Database["public"]["Enums"]["client_kind"] | null
          client_name: string | null
          client_sort_name: string | null
          closed_on: string | null
          conflicts_hit_count: number | null
          conflicts_status:
            | Database["public"]["Enums"]["conflicts_status"]
            | null
          created_at: string | null
          engagement_status:
            | Database["public"]["Enums"]["engagement_status"]
            | null
          fee_terms: Database["public"]["Enums"]["fee_terms"] | null
          id: string | null
          intake_entered_at: string | null
          intake_stage: string | null
          intake_stage_id: string | null
          jurisdiction: string | null
          last_activity_at: string | null
          lead_id: string | null
          lead_name: string | null
          name: string | null
          next_task_due: string | null
          next_task_title: string | null
          number: string | null
          opened_on: string | null
          originating_id: string | null
          originating_name: string | null
          practice_area: string | null
          search_text: string | null
          sort_name: string | null
          stage_entered_at: string | null
          stage_id: string | null
          stage_name: string | null
          stalled: boolean | null
          stalled_after_days: number | null
          status: Database["public"]["Enums"]["matter_status"] | null
          updated_at: string | null
          work_entered_at: string | null
          work_stage: string | null
          work_stage_id: string | null
          workspace_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: "matters_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "client_index"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "matters_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "client_records"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "matters_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "matters_intake_stage_fkey"
            columns: ["intake_stage_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "pipeline_stages"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "matters_originating_member"
            columns: ["workspace_id", "originating_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["workspace_id", "user_id"]
          },
          {
            foreignKeyName: "matters_work_stage_fkey"
            columns: ["work_stage_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "pipeline_stages"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "matters_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matters_workspace_id_lead_id_fkey"
            columns: ["workspace_id", "lead_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["workspace_id", "user_id"]
          },
        ]
      }
      person_index: {
        Row: {
          client_id: string | null
          client_name: string | null
          company: string | null
          contact_roles: string[] | null
          created_at: string | null
          email: string | null
          id: string | null
          last_activity_at: string | null
          name: string | null
          party_roles: string[] | null
          phone: string | null
          record: string | null
          search_text: string | null
          sort_name: string | null
          status: Database["public"]["Enums"]["client_status"] | null
          title: string | null
          workspace_id: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      check_matter_conflicts: { Args: { target: string }; Returns: Json }
      client_facets: {
        Args: { ws: string }
        Returns: {
          practice_areas: string[]
          responsible_ids: string[]
        }[]
      }
      conflict_search: {
        Args: { q: string; ws: string }
        Returns: {
          deleted: boolean
          kind: string
          matter_id: string
          matter_name: string
          matter_number: string
          name: string
          record_id: string
          role: string
          status: string
        }[]
      }
      create_client: {
        Args: {
          p_email?: string
          p_firm: string
          p_id: string
          p_kind: Database["public"]["Enums"]["client_kind"]
          p_name: string
          p_phone?: string
          p_practice_area?: string
          p_responsible?: string
          p_status?: Database["public"]["Enums"]["client_status"]
        }
        Returns: string
      }
      matter_facets: {
        Args: { ws: string }
        Returns: {
          lead_ids: string[]
          practice_areas: string[]
        }[]
      }
      move_matter: {
        Args: { expected_stage: string; target: string; to_stage: string }
        Returns: Json
      }
      timeline: {
        Args: {
          before_at?: string
          before_key?: string
          by_member?: string
          kinds?: string[]
          pinned_only?: boolean
          size?: number
          target_id: string
          target_object: string
        }
        Returns: {
          at: string
          body: string
          by_id: string
          by_name: string
          data: Json
          id: string
          key: string
          kind: string
          matter_id: string
          matter_number: string
          person_id: string
          pinned: boolean
          title: string
        }[]
      }
      update_property: {
        Args: {
          expected: Json
          property: string
          target_id: string
          target_object: string
          value: Json
        }
        Returns: Json
      }
    }
    Enums: {
      activity_kind: "note" | "call" | "meeting"
      ai_run_source: "live" | "replay" | "sample"
      ai_run_status: "succeeded" | "refused" | "failed"
      badge: "verified" | "caution" | "unverified" | "out_of_coverage"
      check_kind:
        | "existence"
        | "metadata"
        | "pin_cite"
        | "quote_fidelity"
        | "proposition_support"
        | "treatment"
      check_outcome:
        | "pass"
        | "not_applicable"
        | "warn"
        | "uncertain"
        | "fail"
        | "out_of_coverage"
      check_performer:
        | "code"
        | "auditor_model"
        | "tiebreaker_model"
        | "treatment_graph"
      client_kind: "person" | "organization"
      client_status: "lead" | "client" | "former"
      conflicts_status: "not_started" | "in_review" | "cleared" | "conflict"
      engagement_status: "not_sent" | "sent" | "signed" | "declined"
      fee_terms: "hourly" | "flat_fee" | "contingency" | "retainer" | "pro_bono"
      matter_status: "intake" | "open" | "closed"
      member_role:
        | "owner"
        | "admin"
        | "attorney"
        | "paralegal"
        | "staff"
        | "billing"
      message_role: "user" | "assistant" | "system"
      party_role:
        | "billing_contact"
        | "decision_maker"
        | "adverse_party"
        | "opposing_counsel"
        | "co_counsel"
        | "related_party"
        | "witness"
        | "expert"
        | "referral_source"
      persona: "student" | "lawyer"
      pipeline_kind: "intake" | "work"
      run_status: "queued" | "running" | "completed" | "failed"
      source_kind:
        | "opinion"
        | "statute"
        | "regulation"
        | "court_rule"
        | "user_document"
        | "record"
      space_kind: "course" | "matter"
      stage_kind: "active" | "open" | "closed"
      study_mode: "learn" | "work"
      workspace_kind: "personal" | "org"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      activity_kind: ["note", "call", "meeting"],
      ai_run_source: ["live", "replay", "sample"],
      ai_run_status: ["succeeded", "refused", "failed"],
      badge: ["verified", "caution", "unverified", "out_of_coverage"],
      check_kind: [
        "existence",
        "metadata",
        "pin_cite",
        "quote_fidelity",
        "proposition_support",
        "treatment",
      ],
      check_outcome: [
        "pass",
        "not_applicable",
        "warn",
        "uncertain",
        "fail",
        "out_of_coverage",
      ],
      check_performer: [
        "code",
        "auditor_model",
        "tiebreaker_model",
        "treatment_graph",
      ],
      client_kind: ["person", "organization"],
      client_status: ["lead", "client", "former"],
      conflicts_status: ["not_started", "in_review", "cleared", "conflict"],
      engagement_status: ["not_sent", "sent", "signed", "declined"],
      fee_terms: ["hourly", "flat_fee", "contingency", "retainer", "pro_bono"],
      matter_status: ["intake", "open", "closed"],
      member_role: [
        "owner",
        "admin",
        "attorney",
        "paralegal",
        "staff",
        "billing",
      ],
      message_role: ["user", "assistant", "system"],
      party_role: [
        "billing_contact",
        "decision_maker",
        "adverse_party",
        "opposing_counsel",
        "co_counsel",
        "related_party",
        "witness",
        "expert",
        "referral_source",
      ],
      persona: ["student", "lawyer"],
      pipeline_kind: ["intake", "work"],
      run_status: ["queued", "running", "completed", "failed"],
      source_kind: [
        "opinion",
        "statute",
        "regulation",
        "court_rule",
        "user_document",
        "record",
      ],
      space_kind: ["course", "matter"],
      stage_kind: ["active", "open", "closed"],
      study_mode: ["learn", "work"],
      workspace_kind: ["personal", "org"],
    },
  },
} as const

