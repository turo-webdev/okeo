export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      ad_campaigns: {
        Row: {
          created_at: string
          created_by: string | null
          currency: string
          daily_budget_cents: number
          duration_days: number
          ends_at: string | null
          external_account_id: string | null
          external_ad_account_id: string | null
          external_ad_id: string | null
          external_campaign_id: string | null
          id: string
          is_demo: boolean
          metrics: NonNullable<Json>
          name: string
          objective: string
          organization_id: string
          platform: string
          source_post_id: string | null
          starts_at: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          currency?: string
          daily_budget_cents?: number
          duration_days?: number
          ends_at?: string | null
          external_account_id?: string | null
          external_ad_account_id?: string | null
          external_ad_id?: string | null
          external_campaign_id?: string | null
          id?: string
          is_demo?: boolean
          metrics?: NonNullable<Json>
          name: string
          objective?: string
          organization_id: string
          platform?: string
          source_post_id?: string | null
          starts_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          currency?: string
          daily_budget_cents?: number
          duration_days?: number
          ends_at?: string | null
          external_account_id?: string | null
          external_ad_account_id?: string | null
          external_ad_id?: string | null
          external_campaign_id?: string | null
          id?: string
          is_demo?: boolean
          metrics?: NonNullable<Json>
          name?: string
          objective?: string
          organization_id?: string
          platform?: string
          source_post_id?: string | null
          starts_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_campaigns_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_campaigns_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_campaigns_organization_id_source_post_id_fkey"
            columns: ["organization_id", "source_post_id"]
            isOneToOne: false
            referencedRelation: "content_posts"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      ad_capi_destinations: {
        Row: {
          channel_id: string | null
          created_at: string
          destination_id: string
          external_account_id: string
          id: string
          is_active: boolean
          label: string
          organization_id: string
          platform: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          channel_id?: string | null
          created_at?: string
          destination_id: string
          external_account_id: string
          id?: string
          is_active?: boolean
          label?: string
          organization_id: string
          platform: string
          updated_at?: string
        }
        Update: {
          channel_id?: string | null
          created_at?: string
          destination_id?: string
          external_account_id?: string
          id?: string
          is_active?: boolean
          label?: string
          organization_id?: string
          platform?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_capi_destinations_organization_id_channel_id_fkey"
            columns: ["organization_id", "channel_id"]
            isOneToOne: false
            referencedRelation: "connected_channels"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "ad_capi_destinations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_conversion_events: {
        Row: {
          action_source: string
          ad_campaign_id: string | null
          attribution_payload: NonNullable<Json>
          contact_id: string | null
          created_at: string
          currency: string
          deal_id: string | null
          destination_results: NonNullable<Json>
          error_detail: string | null
          event_id: string
          event_name: string
          id: number
          match_signals: NonNullable<Json>
          organization_id: string
          sent_at: string | null
          status: string
          value_cents: number
        }
        ComputedFields: never
        Insert: {
          action_source?: string
          ad_campaign_id?: string | null
          attribution_payload?: NonNullable<Json>
          contact_id?: string | null
          created_at?: string
          currency?: string
          deal_id?: string | null
          destination_results?: NonNullable<Json>
          error_detail?: string | null
          event_id: string
          event_name: string
          id?: never
          match_signals?: NonNullable<Json>
          organization_id: string
          sent_at?: string | null
          status?: string
          value_cents?: number
        }
        Update: {
          action_source?: string
          ad_campaign_id?: string | null
          attribution_payload?: NonNullable<Json>
          contact_id?: string | null
          created_at?: string
          currency?: string
          deal_id?: string | null
          destination_results?: NonNullable<Json>
          error_detail?: string | null
          event_id?: string
          event_name?: string
          id?: never
          match_signals?: NonNullable<Json>
          organization_id?: string
          sent_at?: string | null
          status?: string
          value_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "ad_conversion_events_organization_id_ad_campaign_id_fkey"
            columns: ["organization_id", "ad_campaign_id"]
            isOneToOne: false
            referencedRelation: "ad_campaigns"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "ad_conversion_events_organization_id_contact_id_fkey"
            columns: ["organization_id", "contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "ad_conversion_events_organization_id_deal_id_fkey"
            columns: ["organization_id", "deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "ad_conversion_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_sales_sources: {
        Row: {
          created_at: string
          external_account_id: string | null
          id: string
          is_active: boolean
          label: string
          metadata: NonNullable<Json>
          organization_id: string
          source_type: string
          updated_at: string
          webhook_token_hash: string | null
          webhook_token_prefix: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          external_account_id?: string | null
          id?: string
          is_active?: boolean
          label?: string
          metadata?: NonNullable<Json>
          organization_id: string
          source_type: string
          updated_at?: string
          webhook_token_hash?: string | null
          webhook_token_prefix?: string | null
        }
        Update: {
          created_at?: string
          external_account_id?: string | null
          id?: string
          is_active?: boolean
          label?: string
          metadata?: NonNullable<Json>
          organization_id?: string
          source_type?: string
          updated_at?: string
          webhook_token_hash?: string | null
          webhook_token_prefix?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ad_sales_sources_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_tracking_sites: {
        Row: {
          allowed_domains: string[]
          capture_forms: boolean
          checks: NonNullable<Json>
          created_at: string
          custom_hostname: string | null
          custom_hostname_status: string | null
          dns_cname_name: string | null
          dns_cname_target: string | null
          domain: string
          id: string
          install_snippet: string | null
          is_active: boolean
          mode: string
          organization_id: string
          public_key: string
          setup_status: string
          updated_at: string
          zernio_site_id: string | null
          zernio_site_key: string | null
        }
        ComputedFields: never
        Insert: {
          allowed_domains?: string[]
          capture_forms?: boolean
          checks?: NonNullable<Json>
          created_at?: string
          custom_hostname?: string | null
          custom_hostname_status?: string | null
          dns_cname_name?: string | null
          dns_cname_target?: string | null
          domain: string
          id?: string
          install_snippet?: string | null
          is_active?: boolean
          mode?: string
          organization_id: string
          public_key: string
          setup_status?: string
          updated_at?: string
          zernio_site_id?: string | null
          zernio_site_key?: string | null
        }
        Update: {
          allowed_domains?: string[]
          capture_forms?: boolean
          checks?: NonNullable<Json>
          created_at?: string
          custom_hostname?: string | null
          custom_hostname_status?: string | null
          dns_cname_name?: string | null
          dns_cname_target?: string | null
          domain?: string
          id?: string
          install_snippet?: string | null
          is_active?: boolean
          mode?: string
          organization_id?: string
          public_key?: string
          setup_status?: string
          updated_at?: string
          zernio_site_id?: string | null
          zernio_site_key?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ad_tracking_sites_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_credit_purchases: {
        Row: {
          amount_cents: number
          created_at: string
          currency: string
          id: number
          organization_id: string
          replies_credited: number
          stripe_checkout_session_id: string
          stripe_payment_intent_id: string | null
          usage_period_id: number | null
        }
        ComputedFields: never
        Insert: {
          amount_cents?: number
          created_at?: string
          currency?: string
          id?: never
          organization_id: string
          replies_credited: number
          stripe_checkout_session_id: string
          stripe_payment_intent_id?: string | null
          usage_period_id?: number | null
        }
        Update: {
          amount_cents?: number
          created_at?: string
          currency?: string
          id?: never
          organization_id?: string
          replies_credited?: number
          stripe_checkout_session_id?: string
          stripe_payment_intent_id?: string | null
          usage_period_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_credit_purchases_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_credit_purchases_usage_period_id_fkey"
            columns: ["usage_period_id"]
            isOneToOne: false
            referencedRelation: "org_usage_periods"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_settings: {
        Row: {
          ads_focus_goal: string
          ads_instructions: string
          assistant_name: string
          auto_qualify_enabled: boolean
          auto_reply_enabled: boolean
          auto_resume_after_hours: number | null
          auto_resume_after_human_hours: number | null
          bot_goal: string
          business_context: string
          comment_ai_mode: string
          comment_auto_reply_playful: boolean
          comment_auto_reply_positive: boolean
          comment_dm_handoff_enabled: boolean
          comment_dm_reply_variations: string[]
          comment_negative_policy: string
          comment_personality: string
          copywriter_instructions: string
          copywriter_style: string
          disclose_ai_identity: boolean
          enabled: boolean
          followup_delay_hours: number
          followup_enabled: boolean
          followup_message: string
          handle_inbound_audio: string
          handoff_message: string
          handoff_rules: string
          interactive_buttons_enabled: boolean
          max_ai_replies_per_thread: number
          offer_type: string
          organization_id: string
          primary_cta_url: string
          review_ai_mode: string
          tone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ads_focus_goal?: string
          ads_instructions?: string
          assistant_name?: string
          auto_qualify_enabled?: boolean
          auto_reply_enabled?: boolean
          auto_resume_after_hours?: number | null
          auto_resume_after_human_hours?: number | null
          bot_goal?: string
          business_context?: string
          comment_ai_mode?: string
          comment_auto_reply_playful?: boolean
          comment_auto_reply_positive?: boolean
          comment_dm_handoff_enabled?: boolean
          comment_dm_reply_variations?: string[]
          comment_negative_policy?: string
          comment_personality?: string
          copywriter_instructions?: string
          copywriter_style?: string
          disclose_ai_identity?: boolean
          enabled?: boolean
          followup_delay_hours?: number
          followup_enabled?: boolean
          followup_message?: string
          handle_inbound_audio?: string
          handoff_message?: string
          handoff_rules?: string
          interactive_buttons_enabled?: boolean
          max_ai_replies_per_thread?: number
          offer_type?: string
          organization_id: string
          primary_cta_url?: string
          review_ai_mode?: string
          tone?: string
          updated_at?: string
        }
        Update: {
          ads_focus_goal?: string
          ads_instructions?: string
          assistant_name?: string
          auto_qualify_enabled?: boolean
          auto_reply_enabled?: boolean
          auto_resume_after_hours?: number | null
          auto_resume_after_human_hours?: number | null
          bot_goal?: string
          business_context?: string
          comment_ai_mode?: string
          comment_auto_reply_playful?: boolean
          comment_auto_reply_positive?: boolean
          comment_dm_handoff_enabled?: boolean
          comment_dm_reply_variations?: string[]
          comment_negative_policy?: string
          comment_personality?: string
          copywriter_instructions?: string
          copywriter_style?: string
          disclose_ai_identity?: boolean
          enabled?: boolean
          followup_delay_hours?: number
          followup_enabled?: boolean
          followup_message?: string
          handle_inbound_audio?: string
          handoff_message?: string
          handoff_rules?: string
          interactive_buttons_enabled?: boolean
          max_ai_replies_per_thread?: number
          offer_type?: string
          organization_id?: string
          primary_cta_url?: string
          review_ai_mode?: string
          tone?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_usage_ledger: {
        Row: {
          action: string
          agent_role: string
          billable_units: number
          conversation_id: string | null
          created_at: string
          estimated_cost_micros: number
          id: number
          input_tokens: number
          model: string
          organization_id: string
          output_tokens: number
          stripe_meter_reported_at: string | null
          usage_period_id: number | null
        }
        ComputedFields: never
        Insert: {
          action: string
          agent_role?: string
          billable_units?: number
          conversation_id?: string | null
          created_at?: string
          estimated_cost_micros?: number
          id?: never
          input_tokens?: number
          model?: string
          organization_id: string
          output_tokens?: number
          stripe_meter_reported_at?: string | null
          usage_period_id?: number | null
        }
        Update: {
          action?: string
          agent_role?: string
          billable_units?: number
          conversation_id?: string | null
          created_at?: string
          estimated_cost_micros?: number
          id?: never
          input_tokens?: number
          model?: string
          organization_id?: string
          output_tokens?: number
          stripe_meter_reported_at?: string | null
          usage_period_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_usage_ledger_organization_id_conversation_id_fkey"
            columns: ["organization_id", "conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "ai_usage_ledger_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_usage_ledger_usage_period_id_fkey"
            columns: ["usage_period_id"]
            isOneToOne: false
            referencedRelation: "org_usage_periods"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_connect_sessions: {
        Row: {
          completed_at: string | null
          connected_channel_id: string | null
          created_at: string
          encrypted_provider_payload: string | null
          error_code: string | null
          expires_at: string
          id: string
          organization_id: string
          platform: string
          status: string
          target_channel_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          connected_channel_id?: string | null
          created_at?: string
          encrypted_provider_payload?: string | null
          error_code?: string | null
          expires_at: string
          id: string
          organization_id: string
          platform: string
          status?: string
          target_channel_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          completed_at?: string | null
          connected_channel_id?: string | null
          created_at?: string
          encrypted_provider_payload?: string | null
          error_code?: string | null
          expires_at?: string
          id?: string
          organization_id?: string
          platform?: string
          status?: string
          target_channel_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_connect_sessions_connected_channel_fk"
            columns: ["organization_id", "connected_channel_id"]
            isOneToOne: false
            referencedRelation: "connected_channels"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "channel_connect_sessions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_connect_sessions_target_channel_fk"
            columns: ["organization_id", "target_channel_id"]
            isOneToOne: false
            referencedRelation: "connected_channels"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "channel_connect_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      comment_automations: {
        Row: {
          channel_id: string
          created_at: string
          dm_buttons: NonNullable<Json>
          dm_message: string
          external_automation_id: string | null
          id: string
          is_active: boolean
          keywords: string[]
          last_triggered_at: string | null
          match_mode: string
          name: string
          organization_id: string
          platform: string
          platform_post_id: string | null
          public_reply: string
          trigger_count: number
          trigger_type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          created_at?: string
          dm_buttons?: NonNullable<Json>
          dm_message: string
          external_automation_id?: string | null
          id?: string
          is_active?: boolean
          keywords?: string[]
          last_triggered_at?: string | null
          match_mode?: string
          name: string
          organization_id: string
          platform: string
          platform_post_id?: string | null
          public_reply?: string
          trigger_count?: number
          trigger_type?: string
          updated_at?: string
        }
        Update: {
          channel_id?: string
          created_at?: string
          dm_buttons?: NonNullable<Json>
          dm_message?: string
          external_automation_id?: string | null
          id?: string
          is_active?: boolean
          keywords?: string[]
          last_triggered_at?: string | null
          match_mode?: string
          name?: string
          organization_id?: string
          platform?: string
          platform_post_id?: string | null
          public_reply?: string
          trigger_count?: number
          trigger_type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "comment_automations_organization_id_channel_id_fkey"
            columns: ["organization_id", "channel_id"]
            isOneToOne: false
            referencedRelation: "connected_channels"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "comment_automations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      connected_channels: {
        Row: {
          created_at: string
          display_name: string
          external_account_id: string
          handle_or_phone: string
          id: string
          metadata: NonNullable<Json>
          organization_id: string
          platform: string
          provider: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name: string
          external_account_id: string
          handle_or_phone?: string
          id?: string
          metadata?: NonNullable<Json>
          organization_id: string
          platform: string
          provider?: string
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string
          external_account_id?: string
          handle_or_phone?: string
          id?: string
          metadata?: NonNullable<Json>
          organization_id?: string
          platform?: string
          provider?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "connected_channels_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_identities: {
        Row: {
          contact_id: string
          created_at: string
          external_user_id: string
          id: string
          organization_id: string
          platform: string
          username_or_phone: string
        }
        ComputedFields: never
        Insert: {
          contact_id: string
          created_at?: string
          external_user_id: string
          id?: string
          organization_id: string
          platform: string
          username_or_phone?: string
        }
        Update: {
          contact_id?: string
          created_at?: string
          external_user_id?: string
          id?: string
          organization_id?: string
          platform?: string
          username_or_phone?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_identities_organization_id_contact_id_fkey"
            columns: ["organization_id", "contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "contact_identities_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_notes: {
        Row: {
          author_user_id: string | null
          body: string
          contact_id: string
          conversation_id: string | null
          created_at: string
          id: number
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          author_user_id?: string | null
          body: string
          contact_id: string
          conversation_id?: string | null
          created_at?: string
          id?: never
          organization_id: string
          updated_at?: string
        }
        Update: {
          author_user_id?: string | null
          body?: string
          contact_id?: string
          conversation_id?: string | null
          created_at?: string
          id?: never
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_notes_author_user_id_fkey"
            columns: ["author_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_notes_organization_id_contact_id_fkey"
            columns: ["organization_id", "contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "contact_notes_organization_id_conversation_id_fkey"
            columns: ["organization_id", "conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "contact_notes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      contacts: {
        Row: {
          ai_intent_label: string | null
          attribution: NonNullable<Json>
          avatar_url: string | null
          company: string | null
          created_at: string
          email: string | null
          id: string
          lead_score: number
          lead_summary: string | null
          name: string
          next_step_at: string | null
          next_step_title: string | null
          organization_id: string
          owner_user_id: string | null
          phone: string | null
          role_title: string | null
          tags: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ai_intent_label?: string | null
          attribution?: NonNullable<Json>
          avatar_url?: string | null
          company?: string | null
          created_at?: string
          email?: string | null
          id?: string
          lead_score?: number
          lead_summary?: string | null
          name: string
          next_step_at?: string | null
          next_step_title?: string | null
          organization_id: string
          owner_user_id?: string | null
          phone?: string | null
          role_title?: string | null
          tags?: string[]
          updated_at?: string
        }
        Update: {
          ai_intent_label?: string | null
          attribution?: NonNullable<Json>
          avatar_url?: string | null
          company?: string | null
          created_at?: string
          email?: string | null
          id?: string
          lead_score?: number
          lead_summary?: string | null
          name?: string
          next_step_at?: string | null
          next_step_title?: string | null
          organization_id?: string
          owner_user_id?: string | null
          phone?: string | null
          role_title?: string | null
          tags?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contacts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contacts_owner_user_id_fkey"
            columns: ["owner_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      content_posts: {
        Row: {
          caption: string
          channel_ids: string[]
          created_at: string
          created_by: string | null
          external_post_id: string | null
          id: string
          is_demo: boolean
          media_urls: NonNullable<Json>
          organization_id: string
          platform: string
          publish_error: string | null
          published_at: string | null
          scheduled_at: string | null
          status: string
          timezone: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          caption?: string
          channel_ids?: string[]
          created_at?: string
          created_by?: string | null
          external_post_id?: string | null
          id?: string
          is_demo?: boolean
          media_urls?: NonNullable<Json>
          organization_id: string
          platform?: string
          publish_error?: string | null
          published_at?: string | null
          scheduled_at?: string | null
          status?: string
          timezone?: string
          title: string
          updated_at?: string
        }
        Update: {
          caption?: string
          channel_ids?: string[]
          created_at?: string
          created_by?: string | null
          external_post_id?: string | null
          id?: string
          is_demo?: boolean
          media_urls?: NonNullable<Json>
          organization_id?: string
          platform?: string
          publish_error?: string | null
          published_at?: string | null
          scheduled_at?: string | null
          status?: string
          timezone?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "content_posts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_posts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          ai_consecutive_repair_count: number
          ai_conversation_phase: string
          ai_handoff_reason: string | null
          ai_pause_source: string | null
          ai_paused: boolean
          ai_paused_at: string | null
          ai_processing_locked_until: string | null
          ai_reply_count: number
          assigned_to: string | null
          attribution: NonNullable<Json>
          channel_id: string
          contact_id: string
          created_at: string
          external_thread_id: string
          followup_count: number
          followup_sent_at: string | null
          id: string
          last_human_reply_at: string | null
          last_inbound_at: string | null
          last_message_at: string
          last_message_preview: string
          last_processed_inbound_message_id: number | null
          needs_reply: boolean
          organization_id: string
          origin_label: string | null
          origin_type: string
          platform: string
          source_ad_id: string | null
          source_comment_id: string | null
          source_post_id: string | null
          status: string
          unread_count: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ai_consecutive_repair_count?: number
          ai_conversation_phase?: string
          ai_handoff_reason?: string | null
          ai_pause_source?: string | null
          ai_paused?: boolean
          ai_paused_at?: string | null
          ai_processing_locked_until?: string | null
          ai_reply_count?: number
          assigned_to?: string | null
          attribution?: NonNullable<Json>
          channel_id: string
          contact_id: string
          created_at?: string
          external_thread_id: string
          followup_count?: number
          followup_sent_at?: string | null
          id?: string
          last_human_reply_at?: string | null
          last_inbound_at?: string | null
          last_message_at?: string
          last_message_preview?: string
          last_processed_inbound_message_id?: number | null
          needs_reply?: boolean
          organization_id: string
          origin_label?: string | null
          origin_type?: string
          platform: string
          source_ad_id?: string | null
          source_comment_id?: string | null
          source_post_id?: string | null
          status?: string
          unread_count?: number
          updated_at?: string
        }
        Update: {
          ai_consecutive_repair_count?: number
          ai_conversation_phase?: string
          ai_handoff_reason?: string | null
          ai_pause_source?: string | null
          ai_paused?: boolean
          ai_paused_at?: string | null
          ai_processing_locked_until?: string | null
          ai_reply_count?: number
          assigned_to?: string | null
          attribution?: NonNullable<Json>
          channel_id?: string
          contact_id?: string
          created_at?: string
          external_thread_id?: string
          followup_count?: number
          followup_sent_at?: string | null
          id?: string
          last_human_reply_at?: string | null
          last_inbound_at?: string | null
          last_message_at?: string
          last_message_preview?: string
          last_processed_inbound_message_id?: number | null
          needs_reply?: boolean
          organization_id?: string
          origin_label?: string | null
          origin_type?: string
          platform?: string
          source_ad_id?: string | null
          source_comment_id?: string | null
          source_post_id?: string | null
          status?: string
          unread_count?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_org_source_ad_fkey"
            columns: ["organization_id", "source_ad_id"]
            isOneToOne: false
            referencedRelation: "ad_campaigns"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "conversations_org_source_comment_fkey"
            columns: ["organization_id", "source_comment_id"]
            isOneToOne: false
            referencedRelation: "public_comments"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "conversations_org_source_post_fkey"
            columns: ["organization_id", "source_post_id"]
            isOneToOne: false
            referencedRelation: "content_posts"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "conversations_organization_id_channel_id_fkey"
            columns: ["organization_id", "channel_id"]
            isOneToOne: false
            referencedRelation: "connected_channels"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "conversations_organization_id_contact_id_fkey"
            columns: ["organization_id", "contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "conversations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      deals: {
        Row: {
          ai_last_reason: string | null
          contact_id: string
          conversation_id: string | null
          created_at: string
          currency: string
          deal_type: string
          id: string
          last_moved_by: string
          next_step_at: string | null
          next_step_title: string | null
          organization_id: string
          owner_user_id: string | null
          pipeline_id: string
          position: number
          qualification_data: NonNullable<Json>
          source_ad_id: string | null
          source_comment_id: string | null
          source_post_id: string | null
          stage_id: string
          title: string
          updated_at: string
          value_cents: number
        }
        ComputedFields: never
        Insert: {
          ai_last_reason?: string | null
          contact_id: string
          conversation_id?: string | null
          created_at?: string
          currency?: string
          deal_type?: string
          id?: string
          last_moved_by?: string
          next_step_at?: string | null
          next_step_title?: string | null
          organization_id: string
          owner_user_id?: string | null
          pipeline_id: string
          position: number
          qualification_data?: NonNullable<Json>
          source_ad_id?: string | null
          source_comment_id?: string | null
          source_post_id?: string | null
          stage_id: string
          title: string
          updated_at?: string
          value_cents?: number
        }
        Update: {
          ai_last_reason?: string | null
          contact_id?: string
          conversation_id?: string | null
          created_at?: string
          currency?: string
          deal_type?: string
          id?: string
          last_moved_by?: string
          next_step_at?: string | null
          next_step_title?: string | null
          organization_id?: string
          owner_user_id?: string | null
          pipeline_id?: string
          position?: number
          qualification_data?: NonNullable<Json>
          source_ad_id?: string | null
          source_comment_id?: string | null
          source_post_id?: string | null
          stage_id?: string
          title?: string
          updated_at?: string
          value_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "deals_org_source_ad_fkey"
            columns: ["organization_id", "source_ad_id"]
            isOneToOne: false
            referencedRelation: "ad_campaigns"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "deals_org_source_comment_fkey"
            columns: ["organization_id", "source_comment_id"]
            isOneToOne: false
            referencedRelation: "public_comments"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "deals_org_source_post_fkey"
            columns: ["organization_id", "source_post_id"]
            isOneToOne: false
            referencedRelation: "content_posts"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "deals_organization_id_contact_id_fkey"
            columns: ["organization_id", "contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "deals_organization_id_conversation_id_fkey"
            columns: ["organization_id", "conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "deals_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_organization_id_pipeline_id_fkey"
            columns: ["organization_id", "pipeline_id"]
            isOneToOne: false
            referencedRelation: "pipelines"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "deals_organization_id_stage_id_fkey"
            columns: ["organization_id", "stage_id"]
            isOneToOne: false
            referencedRelation: "pipeline_stages"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "deals_owner_user_id_fkey"
            columns: ["owner_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      knowledge_chunks: {
        Row: {
          content: string
          created_at: string
          document_id: string
          embedding: string | null
          fts: unknown
          id: number
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          document_id: string
          embedding?: string | null
          fts?: never
          id?: never
          organization_id: string
        }
        Update: {
          content?: string
          created_at?: string
          document_id?: string
          embedding?: string | null
          fts?: never
          id?: never
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_chunks_organization_id_document_id_fkey"
            columns: ["organization_id", "document_id"]
            isOneToOne: false
            referencedRelation: "knowledge_documents"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "knowledge_chunks_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      knowledge_documents: {
        Row: {
          content_preview: string | null
          created_at: string
          embedding_model: string
          error_detail: string | null
          id: string
          organization_id: string
          source_type: string
          source_url: string | null
          status: string
          storage_path: string | null
          subtitle: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          content_preview?: string | null
          created_at?: string
          embedding_model?: string
          error_detail?: string | null
          id?: string
          organization_id: string
          source_type: string
          source_url?: string | null
          status?: string
          storage_path?: string | null
          subtitle?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          content_preview?: string | null
          created_at?: string
          embedding_model?: string
          error_detail?: string | null
          id?: string
          organization_id?: string
          source_type?: string
          source_url?: string | null
          status?: string
          storage_path?: string | null
          subtitle?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_documents_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      media_assets: {
        Row: {
          created_at: string
          created_by: string | null
          file_name: string
          height: number | null
          id: string
          media_kind: string
          mime_type: string
          organization_id: string
          original_size_bytes: number | null
          size_bytes: number
          storage_path: string
          width: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          file_name: string
          height?: number | null
          id?: string
          media_kind: string
          mime_type: string
          organization_id: string
          original_size_bytes?: number | null
          size_bytes: number
          storage_path: string
          width?: number | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          file_name?: string
          height?: number | null
          id?: string
          media_kind?: string
          mime_type?: string
          organization_id?: string
          original_size_bytes?: number | null
          size_bytes?: number
          storage_path?: string
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "media_assets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          attachments: NonNullable<Json>
          body: string
          channel_id: string
          conversation_id: string
          created_at: string
          direction: string
          error_code: string | null
          error_detail: string | null
          external_message_id: string | null
          id: number
          organization_id: string
          sender_label: string | null
          sender_type: string
          sender_user_id: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          attachments?: NonNullable<Json>
          body?: string
          channel_id: string
          conversation_id: string
          created_at?: string
          direction: string
          error_code?: string | null
          error_detail?: string | null
          external_message_id?: string | null
          id?: never
          organization_id: string
          sender_label?: string | null
          sender_type: string
          sender_user_id?: string | null
          status?: string
        }
        Update: {
          attachments?: NonNullable<Json>
          body?: string
          channel_id?: string
          conversation_id?: string
          created_at?: string
          direction?: string
          error_code?: string | null
          error_detail?: string | null
          external_message_id?: string | null
          id?: never
          organization_id?: string
          sender_label?: string | null
          sender_type?: string
          sender_user_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_organization_id_channel_id_fkey"
            columns: ["organization_id", "channel_id"]
            isOneToOne: false
            referencedRelation: "connected_channels"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "messages_organization_id_conversation_id_fkey"
            columns: ["organization_id", "conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "messages_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_user_id_fkey"
            columns: ["sender_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      org_usage_periods: {
        Row: {
          bonus_ai_replies: number
          created_at: string
          draft_count: number
          id: number
          included_ai_replies: number
          organization_id: string
          overage_ai_replies: number
          period_end: string
          period_start: string
          test_chat_count: number
          updated_at: string
          used_ai_replies: number
        }
        ComputedFields: never
        Insert: {
          bonus_ai_replies?: number
          created_at?: string
          draft_count?: number
          id?: never
          included_ai_replies: number
          organization_id: string
          overage_ai_replies?: number
          period_end: string
          period_start: string
          test_chat_count?: number
          updated_at?: string
          used_ai_replies?: number
        }
        Update: {
          bonus_ai_replies?: number
          created_at?: string
          draft_count?: number
          id?: never
          included_ai_replies?: number
          organization_id?: string
          overage_ai_replies?: number
          period_end?: string
          period_start?: string
          test_chat_count?: number
          updated_at?: string
          used_ai_replies?: number
        }
        Relationships: [
          {
            foreignKeyName: "org_usage_periods_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_invitations: {
        Row: {
          accepted_at: string | null
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string | null
          organization_id: string
          role: string
          status: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          created_at?: string
          email: string
          expires_at: string
          id?: string
          invited_by?: string | null
          organization_id: string
          role: string
          status?: string
          token_hash: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          organization_id?: string
          role?: string
          status?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_invitations_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_invitations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_members: {
        Row: {
          created_at: string
          organization_id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          organization_id: string
          role: string
          user_id: string
        }
        Update: {
          created_at?: string
          organization_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          ai_overage_enabled: boolean
          billing_mode: string
          channel_slots: number
          created_at: string
          currency: string
          current_period_end: string
          current_period_start: string
          id: string
          included_ai_replies_per_channel: number
          industry: string
          kb_document_limit: number
          language: string
          name: string
          onboarding_completed_at: string | null
          onboarding_profile: NonNullable<Json>
          public_id: string
          slug: string
          stripe_ai_overage_item_id: string | null
          stripe_channel_item_id: string | null
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          subscription_status: string
          timezone: string
          trial_ends_at: string | null
          updated_at: string
          zernio_profile_id: string | null
        }
        ComputedFields: never
        Insert: {
          ai_overage_enabled?: boolean
          billing_mode?: string
          channel_slots?: number
          created_at?: string
          currency?: string
          current_period_end?: string
          current_period_start?: string
          id?: string
          included_ai_replies_per_channel?: number
          industry?: string
          kb_document_limit?: number
          language?: string
          name: string
          onboarding_completed_at?: string | null
          onboarding_profile?: NonNullable<Json>
          public_id: string
          slug: string
          stripe_ai_overage_item_id?: string | null
          stripe_channel_item_id?: string | null
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          subscription_status?: string
          timezone?: string
          trial_ends_at?: string | null
          updated_at?: string
          zernio_profile_id?: string | null
        }
        Update: {
          ai_overage_enabled?: boolean
          billing_mode?: string
          channel_slots?: number
          created_at?: string
          currency?: string
          current_period_end?: string
          current_period_start?: string
          id?: string
          included_ai_replies_per_channel?: number
          industry?: string
          kb_document_limit?: number
          language?: string
          name?: string
          onboarding_completed_at?: string | null
          onboarding_profile?: NonNullable<Json>
          public_id?: string
          slug?: string
          stripe_ai_overage_item_id?: string | null
          stripe_channel_item_id?: string | null
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          subscription_status?: string
          timezone?: string
          trial_ends_at?: string | null
          updated_at?: string
          zernio_profile_id?: string | null
        }
        Relationships: []
      }
      pipeline_stages: {
        Row: {
          ai_qualification_hint: string
          capi_event_name: string | null
          color: string
          created_at: string
          id: string
          is_terminal: boolean
          name: string
          organization_id: string
          pipeline_id: string
          position: number
          slug: string
          terminal_outcome: string | null
        }
        ComputedFields: never
        Insert: {
          ai_qualification_hint?: string
          capi_event_name?: string | null
          color?: string
          created_at?: string
          id?: string
          is_terminal?: boolean
          name: string
          organization_id: string
          pipeline_id: string
          position: number
          slug: string
          terminal_outcome?: string | null
        }
        Update: {
          ai_qualification_hint?: string
          capi_event_name?: string | null
          color?: string
          created_at?: string
          id?: string
          is_terminal?: boolean
          name?: string
          organization_id?: string
          pipeline_id?: string
          position?: number
          slug?: string
          terminal_outcome?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pipeline_stages_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pipeline_stages_organization_id_pipeline_id_fkey"
            columns: ["organization_id", "pipeline_id"]
            isOneToOne: false
            referencedRelation: "pipelines"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      pipelines: {
        Row: {
          created_at: string
          id: string
          is_default: boolean
          name: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_default?: boolean
          name?: string
          organization_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_default?: boolean
          name?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pipelines_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          email: string
          full_name: string
          id: string
          updated_at: string
          whatsapp_phone: string | null
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email?: string
          full_name?: string
          id: string
          updated_at?: string
          whatsapp_phone?: string | null
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          updated_at?: string
          whatsapp_phone?: string | null
        }
        Relationships: []
      }
      public_comments: {
        Row: {
          ai_intent: string | null
          ai_replied: boolean
          ai_safety_risk: string | null
          ai_sentiment: string | null
          ai_suggested_dm: string | null
          ai_suggested_reply: string | null
          assigned_to: string | null
          author_handle: string
          author_name: string
          body: string
          channel_id: string | null
          contact_id: string | null
          created_at: string
          dm_conversation_id: string | null
          external_comment_id: string | null
          external_post_id: string | null
          id: string
          is_demo: boolean
          organization_id: string
          platform: string
          post_id: string | null
          public_replied_at: string | null
          public_reply: string | null
          public_reply_status: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ai_intent?: string | null
          ai_replied?: boolean
          ai_safety_risk?: string | null
          ai_sentiment?: string | null
          ai_suggested_dm?: string | null
          ai_suggested_reply?: string | null
          assigned_to?: string | null
          author_handle?: string
          author_name: string
          body: string
          channel_id?: string | null
          contact_id?: string | null
          created_at?: string
          dm_conversation_id?: string | null
          external_comment_id?: string | null
          external_post_id?: string | null
          id?: string
          is_demo?: boolean
          organization_id: string
          platform?: string
          post_id?: string | null
          public_replied_at?: string | null
          public_reply?: string | null
          public_reply_status?: string
          status?: string
          updated_at?: string
        }
        Update: {
          ai_intent?: string | null
          ai_replied?: boolean
          ai_safety_risk?: string | null
          ai_sentiment?: string | null
          ai_suggested_dm?: string | null
          ai_suggested_reply?: string | null
          assigned_to?: string | null
          author_handle?: string
          author_name?: string
          body?: string
          channel_id?: string | null
          contact_id?: string | null
          created_at?: string
          dm_conversation_id?: string | null
          external_comment_id?: string | null
          external_post_id?: string | null
          id?: string
          is_demo?: boolean
          organization_id?: string
          platform?: string
          post_id?: string | null
          public_replied_at?: string | null
          public_reply?: string | null
          public_reply_status?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "public_comments_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "public_comments_organization_id_channel_id_fkey"
            columns: ["organization_id", "channel_id"]
            isOneToOne: false
            referencedRelation: "connected_channels"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "public_comments_organization_id_contact_id_fkey"
            columns: ["organization_id", "contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "public_comments_organization_id_dm_conversation_id_fkey"
            columns: ["organization_id", "dm_conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "public_comments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "public_comments_organization_id_post_id_fkey"
            columns: ["organization_id", "post_id"]
            isOneToOne: false
            referencedRelation: "content_posts"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      reviews: {
        Row: {
          ai_replied: boolean
          ai_suggested_reply: string | null
          author_name: string
          body: string
          channel_id: string | null
          created_at: string
          external_review_id: string | null
          id: string
          is_demo: boolean
          organization_id: string
          provider_platform: string
          public_reply: string | null
          rating: number
          replied_at: string | null
          replied_by: string | null
          reply_status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ai_replied?: boolean
          ai_suggested_reply?: string | null
          author_name: string
          body?: string
          channel_id?: string | null
          created_at?: string
          external_review_id?: string | null
          id?: string
          is_demo?: boolean
          organization_id: string
          provider_platform?: string
          public_reply?: string | null
          rating: number
          replied_at?: string | null
          replied_by?: string | null
          reply_status?: string
          updated_at?: string
        }
        Update: {
          ai_replied?: boolean
          ai_suggested_reply?: string | null
          author_name?: string
          body?: string
          channel_id?: string | null
          created_at?: string
          external_review_id?: string | null
          id?: string
          is_demo?: boolean
          organization_id?: string
          provider_platform?: string
          public_reply?: string | null
          rating?: number
          replied_at?: string | null
          replied_by?: string | null
          reply_status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reviews_organization_id_channel_id_fkey"
            columns: ["organization_id", "channel_id"]
            isOneToOne: false
            referencedRelation: "connected_channels"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "reviews_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_replied_by_fkey"
            columns: ["replied_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      stripe_webhook_events: {
        Row: {
          event_id: string
          event_type: string
          processed_at: string
        }
        ComputedFields: never
        Insert: {
          event_id: string
          event_type: string
          processed_at?: string
        }
        Update: {
          event_id?: string
          event_type?: string
          processed_at?: string
        }
        Relationships: []
      }
      waitlist_entries: {
        Row: {
          business_name: string
          created_at: string
          email: string
          favorite_network: string
          full_name: string
          id: number
          source: string
          status: string
          updated_at: string
          whatsapp: string
        }
        ComputedFields: never
        Insert: {
          business_name: string
          created_at?: string
          email: string
          favorite_network: string
          full_name: string
          id?: never
          source?: string
          status?: string
          updated_at?: string
          whatsapp: string
        }
        Update: {
          business_name?: string
          created_at?: string
          email?: string
          favorite_network?: string
          full_name?: string
          id?: never
          source?: string
          status?: string
          updated_at?: string
          whatsapp?: string
        }
        Relationships: []
      }
      workspace_events: {
        Row: {
          created_at: string
          created_by: string | null
          cta_instructions: string | null
          description: string
          ends_at: string
          id: string
          is_active: boolean
          location_or_url: string | null
          organization_id: string
          starts_at: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          cta_instructions?: string | null
          description: string
          ends_at: string
          id?: string
          is_active?: boolean
          location_or_url?: string | null
          organization_id: string
          starts_at: string
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          cta_instructions?: string | null
          description?: string
          ends_at?: string
          id?: string
          is_active?: boolean
          location_or_url?: string | null
          organization_id?: string
          starts_at?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_events_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      zernio_webhook_events: {
        Row: {
          event_id: string
          event_type: string
          processed_at: string
        }
        ComputedFields: never
        Insert: {
          event_id: string
          event_type: string
          processed_at?: string
        }
        Update: {
          event_id?: string
          event_type?: string
          processed_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      acquire_conversation_ai_lease_rpc: {
        Args: {
          p_conversation_id: string
          p_lease_seconds?: number
          p_message_id: number
          p_org_id: string
        }
        Returns: {
          acquired: boolean
          latest_inbound_id: number
          reason: string
        }[]
      }
      claim_ads_sync_lease_rpc: {
        Args: { p_force?: boolean; p_org_id: string }
        Returns: Json
      }
      consume_ai_quota_rpc: {
        Args: { p_action?: string; p_org_id: string }
        Returns: {
          allowed: boolean
          draft_count: number
          included_ai_replies: number
          overage_ai_replies: number
          reason: string
          test_chat_count: number
          usage_period_id: number
          used_ai_replies: number
        }[]
      }
      credit_ai_bonus_replies_rpc: {
        Args: {
          p_amount_cents: number
          p_currency?: string
          p_org_id: string
          p_payment_intent_id: string
          p_replies: number
          p_session_id: string
        }
        Returns: {
          bonus_ai_replies: number
          credited: boolean
          reason: string
          usage_period_id: number
        }[]
      }
      finish_ads_sync_lease_rpc: {
        Args: { p_lease_id: string; p_org_id: string; p_success: boolean }
        Returns: boolean
      }
      get_ads_overview_rpc: { Args: { p_org_id: string }; Returns: Json }
      get_ai_roi_metrics_rpc: { Args: { p_org_id: string }; Returns: Json }
      get_inbox_list_rpc: {
        Args: {
          p_ad_id?: string
          p_filter?: string
          p_limit?: number
          p_offset?: number
          p_org_id: string
          p_platform?: string
          p_query?: string
          p_view?: string
        }
        Returns: Json
      }
      list_ads_sync_targets_rpc: {
        Args: { p_limit?: number }
        Returns: {
          organization_id: string
        }[]
      }
      release_conversation_ai_lease_rpc: {
        Args: {
          p_conversation_id: string
          p_org_id: string
          p_processed_message_id?: number
        }
        Returns: undefined
      }
      renew_ads_sync_lease_rpc: {
        Args: { p_lease_id: string; p_org_id: string }
        Returns: boolean
      }
      replace_knowledge_index_rpc: {
        Args: {
          p_chunks: Json
          p_document_id: string
          p_expected_updated_at: string
          p_org_id: string
        }
        Returns: Json
      }
      search_knowledge_hybrid_rpc: {
        Args: {
          p_limit?: number
          p_org_id: string
          p_query_embedding?: string
          p_query_text: string
        }
        Returns: {
          chunk_id: number
          content: string
          document_id: string
          document_title: string
          score: number
        }[]
      }
      verify_conversation_ready_for_ai_send_rpc: {
        Args: {
          p_conversation_id: string
          p_expected_inbound_message_id: number
          p_org_id: string
        }
        Returns: {
          ready: boolean
          reason: string
        }[]
      }
    }
    Enums: {
      [_ in never]: never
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
