export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      actors: {
        Row: {
          id: string;
          kind: string;
          display_name: string;
          role: string | null;
          email: string | null;
          external_key: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          kind: string;
          display_name: string;
          role?: string | null;
          email?: string | null;
          external_key?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          kind?: string;
          display_name?: string;
          role?: string | null;
          email?: string | null;
          external_key?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      app_settings: {
        Row: {
          id: boolean;
          voucher_validity_days: number;
          pending_order_expiry_hours: number;
          member_min_age_years: number;
          updated_at: string;
        };
        Insert: {
          id?: boolean;
          voucher_validity_days?: number;
          pending_order_expiry_hours?: number;
          member_min_age_years?: number;
          updated_at?: string;
        };
        Update: {
          id?: boolean;
          voucher_validity_days?: number;
          pending_order_expiry_hours?: number;
          member_min_age_years?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      customers: {
        Row: {
          id: string;
          phone: string;
          name: string;
          email: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          phone: string;
          name: string;
          email?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          phone?: string;
          name?: string;
          email?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      delivery_channels: {
        Row: {
          code: string;
          transport: string;
          audience: string;
          label: string;
        };
        Insert: {
          code: string;
          transport: string;
          audience: string;
          label: string;
        };
        Update: {
          code?: string;
          transport?: string;
          audience?: string;
          label?: string;
        };
        Relationships: [];
      };
      delivery_method_channels: {
        Row: {
          method: string;
          channel: string;
        };
        Insert: {
          method: string;
          channel: string;
        };
        Update: {
          method?: string;
          channel?: string;
        };
        Relationships: [
          {
            foreignKeyName: "delivery_method_channels_channel_fkey";
            columns: ["channel"];
            isOneToOne: false;
            referencedRelation: "delivery_channels";
            referencedColumns: ["code"];
          },
          {
            foreignKeyName: "delivery_method_channels_method_fkey";
            columns: ["method"];
            isOneToOne: false;
            referencedRelation: "delivery_methods";
            referencedColumns: ["code"];
          }
        ];
      };
      delivery_methods: {
        Row: {
          code: string;
          label: string;
        };
        Insert: {
          code: string;
          label: string;
        };
        Update: {
          code?: string;
          label?: string;
        };
        Relationships: [];
      };
      followup_stages: {
        Row: {
          stage: string;
          min_days: number | null;
          label: string;
          sort_order: number;
        };
        Insert: {
          stage: string;
          min_days?: number | null;
          label: string;
          sort_order: number;
        };
        Update: {
          stage?: string;
          min_days?: number | null;
          label?: string;
          sort_order?: number;
        };
        Relationships: [];
      };
      member_claim_voids: {
        Row: {
          id: string;
          claim_id: string;
          member_id: string;
          period_id: string;
          milestone: number;
          reward_name: string;
          service_id: string | null;
          service_name: string | null;
          claimed_by: string;
          claimed_at: string;
          voided_by: string | null;
          voided_at: string;
        };
        Insert: {
          id?: string;
          claim_id: string;
          member_id: string;
          period_id?: string;
          milestone: number;
          reward_name: string;
          service_id?: string | null;
          service_name?: string | null;
          claimed_by: string;
          claimed_at: string;
          voided_by?: string | null;
          voided_at?: string;
        };
        Update: {
          id?: string;
          claim_id?: string;
          member_id?: string;
          period_id?: string;
          milestone?: number;
          reward_name?: string;
          service_id?: string | null;
          service_name?: string | null;
          claimed_by?: string;
          claimed_at?: string;
          voided_by?: string | null;
          voided_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "member_claim_voids_claimed_by_fkey";
            columns: ["claimed_by"];
            isOneToOne: false;
            referencedRelation: "actors";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_claim_voids_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_claim_voids_milestone_fkey";
            columns: ["milestone"];
            isOneToOne: false;
            referencedRelation: "member_rewards";
            referencedColumns: ["milestone"];
          },
          {
            foreignKeyName: "member_claim_voids_period_id_fkey";
            columns: ["period_id"];
            isOneToOne: false;
            referencedRelation: "member_periods";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_claim_voids_service_id_fkey";
            columns: ["service_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_claim_voids_voided_by_fkey";
            columns: ["voided_by"];
            isOneToOne: false;
            referencedRelation: "actors";
            referencedColumns: ["id"];
          }
        ];
      };
      member_periods: {
        Row: {
          id: string;
          member_id: string;
          starts_on: string;
          ends_on: string;
          carried_tier: number;
        };
        Insert: {
          id?: string;
          member_id: string;
          starts_on: string;
          ends_on: string;
          carried_tier?: number;
        };
        Update: {
          id?: string;
          member_id?: string;
          starts_on?: string;
          ends_on?: string;
          carried_tier?: number;
        };
        Relationships: [
          {
            foreignKeyName: "member_periods_carried_tier_fkey";
            columns: ["carried_tier"];
            isOneToOne: false;
            referencedRelation: "member_tiers";
            referencedColumns: ["tier"];
          },
          {
            foreignKeyName: "member_periods_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          }
        ];
      };
      member_tiers: {
        Row: {
          tier: number;
          name: string;
          min_stamps: number;
          benefit_label: string | null;
          discount_percent: number;
        };
        Insert: {
          tier: number;
          name: string;
          min_stamps: number;
          benefit_label?: string | null;
          discount_percent?: number;
        };
        Update: {
          tier?: number;
          name?: string;
          min_stamps?: number;
          benefit_label?: string | null;
          discount_percent?: number;
        };
        Relationships: [];
      };
      member_visits: {
        Row: {
          id: string;
          member_id: string;
          visit_date: string;
          source: string;
          receipt_key: string | null;
          created_by: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          member_id: string;
          visit_date: string;
          source: string;
          receipt_key?: string | null;
          created_by: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          member_id?: string;
          visit_date?: string;
          source?: string;
          receipt_key?: string | null;
          created_by?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "member_visits_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "actors";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_visits_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_visits_receipt_key_fkey";
            columns: ["receipt_key"];
            isOneToOne: true;
            referencedRelation: "panel_stamp_receipts";
            referencedColumns: ["receipt_key"];
          }
        ];
      };
      order_item_components: {
        Row: {
          order_item_id: string;
          sort_order: number;
          component_id: string | null;
          treatment_name: string;
          duration: number;
          quantity: number;
          unit_value: number;
        };
        Insert: {
          order_item_id: string;
          sort_order: number;
          component_id?: string | null;
          treatment_name: string;
          duration: number;
          quantity: number;
          unit_value: number;
        };
        Update: {
          order_item_id?: string;
          sort_order?: number;
          component_id?: string | null;
          treatment_name?: string;
          duration?: number;
          quantity?: number;
          unit_value?: number;
        };
        Relationships: [
          {
            foreignKeyName: "order_item_components_component_id_fkey";
            columns: ["component_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_item_components_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: false;
            referencedRelation: "order_items";
            referencedColumns: ["id"];
          }
        ];
      };
      order_payments: {
        Row: {
          order_id: string;
          provider: string;
          method_group: string;
          method_code: string | null;
          sub_method_code: string | null;
          provider_order_id: string | null;
          provider_order_number: string | null;
          provider_transaction_id: string | null;
          provider_store_id: string | null;
          provider_status: string | null;
          provider_payment_status: string | null;
          payment_url: string | null;
          paid_at: string | null;
          last_event_at: string | null;
          last_checked_at: string | null;
          state_version: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          order_id: string;
          provider: string;
          method_group: string;
          method_code?: string | null;
          sub_method_code?: string | null;
          provider_order_id?: string | null;
          provider_order_number?: string | null;
          provider_transaction_id?: string | null;
          provider_store_id?: string | null;
          provider_status?: string | null;
          provider_payment_status?: string | null;
          payment_url?: string | null;
          paid_at?: string | null;
          last_event_at?: string | null;
          last_checked_at?: string | null;
          state_version?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          order_id?: string;
          provider?: string;
          method_group?: string;
          method_code?: string | null;
          sub_method_code?: string | null;
          provider_order_id?: string | null;
          provider_order_number?: string | null;
          provider_transaction_id?: string | null;
          provider_store_id?: string | null;
          provider_status?: string | null;
          provider_payment_status?: string | null;
          payment_url?: string | null;
          paid_at?: string | null;
          last_event_at?: string | null;
          last_checked_at?: string | null;
          state_version?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_payments_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: true;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_payments_provider_fkey";
            columns: ["provider"];
            isOneToOne: false;
            referencedRelation: "payment_providers";
            referencedColumns: ["code"];
          }
        ];
      };
      order_status_events: {
        Row: {
          id: string;
          order_id: string;
          from_status: Database["public"]["Enums"]["payment_status"] | null;
          to_status: Database["public"]["Enums"]["payment_status"];
          source: string;
          actor_id: string;
          reason: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          order_id: string;
          from_status?: Database["public"]["Enums"]["payment_status"] | null;
          to_status: Database["public"]["Enums"]["payment_status"];
          source: string;
          actor_id: string;
          reason?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          order_id?: string;
          from_status?: Database["public"]["Enums"]["payment_status"] | null;
          to_status?: Database["public"]["Enums"]["payment_status"];
          source?: string;
          actor_id?: string;
          reason?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_status_events_actor_id_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "actors";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_status_events_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          }
        ];
      };
      payment_providers: {
        Row: {
          code: string;
          name: string;
          is_active: boolean;
        };
        Insert: {
          code: string;
          name: string;
          is_active?: boolean;
        };
        Update: {
          code?: string;
          name?: string;
          is_active?: boolean;
        };
        Relationships: [];
      };
      promotion_prices: {
        Row: {
          promotion_id: string;
          service_id: string;
          sale_price: number;
        };
        Insert: {
          promotion_id: string;
          service_id: string;
          sale_price: number;
        };
        Update: {
          promotion_id?: string;
          service_id?: string;
          sale_price?: number;
        };
        Relationships: [
          {
            foreignKeyName: "promotion_prices_promotion_id_fkey";
            columns: ["promotion_id"];
            isOneToOne: false;
            referencedRelation: "promotions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "promotion_prices_service_id_fkey";
            columns: ["service_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          }
        ];
      };
      promotions: {
        Row: {
          id: string;
          name: string;
          starts_at: string;
          ends_at: string;
          is_active: boolean;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          starts_at: string;
          ends_at: string;
          is_active?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          starts_at?: string;
          ends_at?: string;
          is_active?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "promotions_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "actors";
            referencedColumns: ["id"];
          }
        ];
      };
      service_components: {
        Row: {
          id: string;
          bundle_id: string;
          component_id: string | null;
          label: string | null;
          quantity: number;
          duration: number | null;
          unit_value: number | null;
          sort_order: number;
        };
        Insert: {
          id?: string;
          bundle_id: string;
          component_id?: string | null;
          label?: string | null;
          quantity?: number;
          duration?: number | null;
          unit_value?: number | null;
          sort_order?: number;
        };
        Update: {
          id?: string;
          bundle_id?: string;
          component_id?: string | null;
          label?: string | null;
          quantity?: number;
          duration?: number | null;
          unit_value?: number | null;
          sort_order?: number;
        };
        Relationships: [
          {
            foreignKeyName: "service_components_bundle_id_fkey";
            columns: ["bundle_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_components_component_id_fkey";
            columns: ["component_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          }
        ];
      };
      service_locations: {
        Row: {
          id: string;
          name: string;
          sort_order: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          sort_order?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          sort_order?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      voucher_events: {
        Row: {
          id: string;
          seq: number;
          voucher_id: string;
          session_id: string | null;
          event_type: string;
          occurred_at: string;
          recorded_at: string;
          actor_id: string;
          source: string;
          receipt_key: string | null;
          reason: string | null;
          old_expiry_date: string | null;
          new_expiry_date: string | null;
        };
        Insert: {
          id?: string;
          voucher_id: string;
          session_id?: string | null;
          event_type: string;
          occurred_at?: string;
          recorded_at?: string;
          actor_id: string;
          source: string;
          receipt_key?: string | null;
          reason?: string | null;
          old_expiry_date?: string | null;
          new_expiry_date?: string | null;
        };
        Update: {
          id?: string;
          voucher_id?: string;
          session_id?: string | null;
          event_type?: string;
          occurred_at?: string;
          recorded_at?: string;
          actor_id?: string;
          source?: string;
          receipt_key?: string | null;
          reason?: string | null;
          old_expiry_date?: string | null;
          new_expiry_date?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "voucher_events_actor_id_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "actors";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "voucher_events_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "voucher_sessions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "voucher_events_voucher_id_fkey";
            columns: ["voucher_id"];
            isOneToOne: false;
            referencedRelation: "vouchers";
            referencedColumns: ["id"];
          }
        ];
      };
      voucher_sessions: {
        Row: {
          id: string;
          voucher_id: string;
          position: number;
          component_id: string | null;
          treatment_name: string;
          duration: number;
          list_amount: number;
          paid_amount: number | null;
          redeemed_at: string | null;
          redeemed_by: string | null;
          receipt_key: string | null;
        };
        Insert: {
          id?: string;
          voucher_id: string;
          position: number;
          component_id?: string | null;
          treatment_name: string;
          duration: number;
          list_amount: number;
          paid_amount?: number | null;
          redeemed_at?: string | null;
          redeemed_by?: string | null;
          receipt_key?: string | null;
        };
        Update: {
          id?: string;
          voucher_id?: string;
          position?: number;
          component_id?: string | null;
          treatment_name?: string;
          duration?: number;
          list_amount?: number;
          paid_amount?: number | null;
          redeemed_at?: string | null;
          redeemed_by?: string | null;
          receipt_key?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "voucher_sessions_component_id_fkey";
            columns: ["component_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "voucher_sessions_redeemed_by_fkey";
            columns: ["redeemed_by"];
            isOneToOne: false;
            referencedRelation: "actors";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "voucher_sessions_voucher_id_fkey";
            columns: ["voucher_id"];
            isOneToOne: false;
            referencedRelation: "vouchers";
            referencedColumns: ["id"];
          }
        ];
      };
      service_categories: {
        Row: {
          id: string;
          slug: string;
          name: string;
          sort_order: number;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          slug: string;
          name: string;
          sort_order?: number;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          name?: string;
          sort_order?: number;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      services: {
        Row: {
          id: string;
          name: string;
          description: string | null;
          duration: number;
          price: number;
          category: "MASSAGE" | "FACIAL" | "BODY_TREATMENT" | "PACKAGE";
          category_id: string | null;
          image_url: string | null;
          is_active: boolean;
          scalev_product_id: number | null;
          scalev_variant_id: number | null;
          scalev_variant_unique_id: string | null;
          scalev_sync_status: string | null;
          scalev_last_synced_at: string | null;
          created_at: string;
          updated_at: string;
          kind: string;
          base_price: number;
          list_price: number | null;
          active_promotion_id: string | null;
          location_id: string | null;
        };
        Insert: {
          id?: string;
          name: string;
          description?: string | null;
          duration: number;
          price: number;
          category?: "MASSAGE" | "FACIAL" | "BODY_TREATMENT" | "PACKAGE";
          category_id?: string | null;
          image_url?: string | null;
          is_active?: boolean;
          scalev_product_id?: number | null;
          scalev_variant_id?: number | null;
          scalev_variant_unique_id?: string | null;
          scalev_sync_status?: string | null;
          scalev_last_synced_at?: string | null;
          created_at?: string;
          updated_at?: string;
          kind?: string;
          base_price?: number;
          list_price?: number | null;
          active_promotion_id?: string | null;
          location_id?: string | null;
        };
        Update: {
          id?: string;
          name?: string;
          description?: string | null;
          duration?: number;
          price?: number;
          category?: "MASSAGE" | "FACIAL" | "BODY_TREATMENT" | "PACKAGE";
          category_id?: string | null;
          image_url?: string | null;
          is_active?: boolean;
          scalev_product_id?: number | null;
          scalev_variant_id?: number | null;
          scalev_variant_unique_id?: string | null;
          scalev_sync_status?: string | null;
          scalev_last_synced_at?: string | null;
          created_at?: string;
          updated_at?: string;
          kind?: string;
          base_price?: number;
          list_price?: number | null;
          active_promotion_id?: string | null;
          location_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "services_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "service_categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "services_active_promotion_id_fkey";
            columns: ["active_promotion_id"];
            isOneToOne: false;
            referencedRelation: "promotions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "services_location_id_fkey";
            columns: ["location_id"];
            isOneToOne: false;
            referencedRelation: "service_locations";
            referencedColumns: ["id"];
          }
        ];
      };
      vouchers: {
        Row: {
          id: string;
          code: string;
          source_order_id: string | null;
          source_order_item_id: string | null;
          service_id: string;
          recipient_name: string;
          recipient_email: string | null;
          sender_name: string;
          sender_message: string | null;
          purchase_date: string;
          expiry_date: string;
          is_redeemed: boolean;
          redeemed_at: string | null;
          amount: number;
          created_at: string;
          service_name: string;
          service_duration: number;
          session_count: number;
          redeemed_session_count: number;
          voided_at: string | null;
          voided_by: string | null;
          void_reason: string | null;
          archived_at: string | null;
          archived_by: string | null;
        };
        Insert: {
          id?: string;
          code: string;
          source_order_id?: string | null;
          source_order_item_id?: string | null;
          service_id: string;
          recipient_name: string;
          recipient_email: string | null;
          sender_name: string;
          sender_message?: string | null;
          purchase_date?: string;
          expiry_date: string;
          is_redeemed?: boolean;
          redeemed_at?: string | null;
          amount: number;
          created_at?: string;
          service_name?: string;
          service_duration?: number;
          session_count?: number;
          redeemed_session_count?: number;
          voided_at?: string | null;
          voided_by?: string | null;
          void_reason?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
        };
        Update: {
          id?: string;
          code?: string;
          source_order_id?: string | null;
          source_order_item_id?: string | null;
          service_id?: string;
          recipient_name?: string;
          recipient_email?: string | null;
          sender_name?: string;
          sender_message?: string | null;
          purchase_date?: string;
          expiry_date?: string;
          is_redeemed?: boolean;
          redeemed_at?: string | null;
          amount?: number;
          created_at?: string;
          service_name?: string;
          service_duration?: number;
          session_count?: number;
          redeemed_session_count?: number;
          voided_at?: string | null;
          voided_by?: string | null;
          void_reason?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "vouchers_source_order_id_fkey";
            columns: ["source_order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "vouchers_source_order_item_id_fkey";
            columns: ["source_order_item_id"];
            isOneToOne: false;
            referencedRelation: "order_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "vouchers_service_id_fkey";
            columns: ["service_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          }
        ];
      };
      voucher_delivery_outbox: {
        Row: {
          id: string;
          order_id: string;
          order_item_id: string | null;
          voucher_id: string;
          channel: Database["public"]["Enums"]["voucher_delivery_channel"];
          status: Database["public"]["Enums"]["voucher_delivery_status"];
          attempt_count: number;
          next_attempt_at: string;
          claimed_at: string | null;
          claim_token: string | null;
          handoff_url: string | null;
          sent_at: string | null;
          last_error: string | null;
          created_at: string;
          updated_at: string;
          delivery_channel: string;
        };
        Insert: {
          id?: string;
          order_id: string;
          order_item_id?: string | null;
          voucher_id: string;
          channel: Database["public"]["Enums"]["voucher_delivery_channel"];
          status?: Database["public"]["Enums"]["voucher_delivery_status"];
          attempt_count?: number;
          next_attempt_at?: string;
          claimed_at?: string | null;
          claim_token?: string | null;
          handoff_url?: string | null;
          sent_at?: string | null;
          last_error?: string | null;
          created_at?: string;
          updated_at?: string;
          delivery_channel?: string;
        };
        Update: {
          id?: string;
          order_id?: string;
          order_item_id?: string | null;
          voucher_id?: string;
          channel?: Database["public"]["Enums"]["voucher_delivery_channel"];
          status?: Database["public"]["Enums"]["voucher_delivery_status"];
          attempt_count?: number;
          next_attempt_at?: string;
          claimed_at?: string | null;
          claim_token?: string | null;
          handoff_url?: string | null;
          sent_at?: string | null;
          last_error?: string | null;
          created_at?: string;
          updated_at?: string;
          delivery_channel?: string;
        };
        Relationships: [
          {
            foreignKeyName: "voucher_delivery_outbox_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "voucher_delivery_outbox_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: false;
            referencedRelation: "order_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "voucher_delivery_outbox_voucher_id_fkey";
            columns: ["voucher_id"];
            isOneToOne: false;
            referencedRelation: "vouchers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "voucher_delivery_outbox_delivery_channel_fkey";
            columns: ["delivery_channel"];
            isOneToOne: false;
            referencedRelation: "delivery_channels";
            referencedColumns: ["code"];
          }
        ];
      };
      discount_codes: {
        Row: {
          id: string;
          code: string;
          normalized_code: string;
          is_active: boolean;
          discount_type: string;
          discount_value: number;
          starts_at: string | null;
          ends_at: string | null;
          max_total_uses: number | null;
          max_uses_per_customer: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          code: string;
          normalized_code?: string;
          is_active?: boolean;
          discount_type: string;
          discount_value: number;
          starts_at?: string | null;
          ends_at?: string | null;
          max_total_uses?: number | null;
          max_uses_per_customer?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          code?: string;
          normalized_code?: string;
          is_active?: boolean;
          discount_type?: string;
          discount_value?: number;
          starts_at?: string | null;
          ends_at?: string | null;
          max_total_uses?: number | null;
          max_uses_per_customer?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      discount_code_redemptions: {
        Row: {
          id: string;
          discount_code_id: string | null;
          order_id: string | null;
          customer_email_normalized: string;
          customer_phone_normalized: string;
          status: string;
          discount_snapshot_type: string;
          discount_snapshot_value: number;
          subtotal_amount: number;
          discount_amount: number;
          final_total_amount: number;
          redeemed_at: string | null;
          created_at: string;
          updated_at: string;
          code_snapshot: string;
          customer_id: string;
        };
        Insert: {
          id?: string;
          discount_code_id?: string | null;
          order_id?: string | null;
          customer_email_normalized: string;
          customer_phone_normalized: string;
          status: string;
          discount_snapshot_type: string;
          discount_snapshot_value: number;
          subtotal_amount: number;
          discount_amount: number;
          final_total_amount: number;
          redeemed_at?: string | null;
          created_at?: string;
          updated_at?: string;
          code_snapshot?: string;
          customer_id?: string;
        };
        Update: {
          id?: string;
          discount_code_id?: string | null;
          order_id?: string | null;
          customer_email_normalized?: string;
          customer_phone_normalized?: string;
          status?: string;
          discount_snapshot_type?: string;
          discount_snapshot_value?: number;
          subtotal_amount?: number;
          discount_amount?: number;
          final_total_amount?: number;
          redeemed_at?: string | null;
          created_at?: string;
          updated_at?: string;
          code_snapshot?: string;
          customer_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "discount_code_redemptions_discount_code_id_fkey";
            columns: ["discount_code_id"];
            isOneToOne: false;
            referencedRelation: "discount_codes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "discount_code_redemptions_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: true;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "discount_code_redemptions_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          }
        ];
      };
      order_status_sessions: {
        Row: {
          id: string;
          order_id: string;
          token_hash: string;
          expires_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          order_id: string;
          token_hash: string;
          expires_at: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          order_id?: string;
          token_hash?: string;
          expires_at?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_status_sessions_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          }
        ];
      };
      orders: {
        Row: {
          id: string;
          voucher_id: string | null; // Nullable - set after payment success
          customer_email: string;
          customer_name: string;
          customer_phone: string;
          payment_method: "CREDIT_CARD" | "BANK_TRANSFER" | "E_WALLET";
          payment_status: "PENDING" | "COMPLETED" | "FAILED" | "REFUNDED";
          payment_provider: string;
          payment_provider_event_at: string | null;
          payment_state_version: number;
          subtotal_amount: number;
          discount_code_id: string | null;
          discount_code: string | null;
          discount_type_snapshot: string | null;
          discount_value_snapshot: number | null;
          discount_amount: number;
          total_amount: number;
          created_at: string;
          // Payment gateway fields
          payment_order_id: string | null;
          public_access_token: string;
          payment_transaction_id: string | null;
          payment_type: string | null;
          payment_transaction_time: string | null;
          payment_link: string | null;
          scalev_order_pk: string | null;
          scalev_order_id: string | null;
          scalev_pg_reference_id: string | null;
          scalev_payment_method: string | null;
          scalev_sub_payment_method: string | null;
          scalev_store_unique_id: string | null;
          scalev_last_checked_at: string | null;
          scalev_raw_status: string | null;
          scalev_raw_payment_status: string | null;
          // Recipient info for voucher creation
          service_id: string | null;
          recipient_name: string | null;
          recipient_email: string | null;
          recipient_phone: string | null;
          sender_message: string | null;
          delivery_method: "EMAIL" | "WHATSAPP" | "BOTH" | null;
          send_to: "PURCHASER" | "RECIPIENT" | null;
          customer_id: string;
          expired_at: string | null;
          archived_at: string | null;
          archived_by: string | null;
        };
        Insert: {
          id?: string;
          voucher_id?: string | null;
          customer_email: string;
          customer_name: string;
          customer_phone: string;
          payment_method: "CREDIT_CARD" | "BANK_TRANSFER" | "E_WALLET";
          payment_status?: "PENDING" | "COMPLETED" | "FAILED" | "REFUNDED";
          payment_provider?: string;
          payment_provider_event_at?: string | null;
          payment_state_version?: number;
          subtotal_amount?: number;
          discount_code_id?: string | null;
          discount_code?: string | null;
          discount_type_snapshot?: string | null;
          discount_value_snapshot?: number | null;
          discount_amount?: number;
          total_amount: number;
          created_at?: string;
          // Payment gateway fields
          payment_order_id?: string | null;
          public_access_token?: string;
          payment_transaction_id?: string | null;
          payment_type?: string | null;
          payment_transaction_time?: string | null;
          payment_link?: string | null;
          scalev_order_pk?: string | null;
          scalev_order_id?: string | null;
          scalev_pg_reference_id?: string | null;
          scalev_payment_method?: string | null;
          scalev_sub_payment_method?: string | null;
          scalev_store_unique_id?: string | null;
          scalev_last_checked_at?: string | null;
          scalev_raw_status?: string | null;
          scalev_raw_payment_status?: string | null;
          // Recipient info for voucher creation
          service_id?: string | null;
          recipient_name?: string | null;
          recipient_email?: string | null;
          recipient_phone?: string | null;
          sender_message?: string | null;
          delivery_method?: "EMAIL" | "WHATSAPP" | "BOTH" | null;
          send_to?: "PURCHASER" | "RECIPIENT" | null;
          customer_id?: string;
          expired_at?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
        };
        Update: {
          id?: string;
          voucher_id?: string | null;
          customer_email?: string;
          customer_name?: string;
          customer_phone?: string;
          payment_method?: "CREDIT_CARD" | "BANK_TRANSFER" | "E_WALLET";
          payment_status?: "PENDING" | "COMPLETED" | "FAILED" | "REFUNDED";
          payment_provider?: string;
          payment_provider_event_at?: string | null;
          payment_state_version?: number;
          subtotal_amount?: number;
          discount_code_id?: string | null;
          discount_code?: string | null;
          discount_type_snapshot?: string | null;
          discount_value_snapshot?: number | null;
          discount_amount?: number;
          total_amount?: number;
          created_at?: string;
          // Payment gateway fields
          payment_order_id?: string | null;
          public_access_token?: string;
          payment_transaction_id?: string | null;
          payment_type?: string | null;
          payment_transaction_time?: string | null;
          payment_link?: string | null;
          scalev_order_pk?: string | null;
          scalev_order_id?: string | null;
          scalev_pg_reference_id?: string | null;
          scalev_payment_method?: string | null;
          scalev_sub_payment_method?: string | null;
          scalev_store_unique_id?: string | null;
          scalev_last_checked_at?: string | null;
          scalev_raw_status?: string | null;
          scalev_raw_payment_status?: string | null;
          // Recipient info for voucher creation
          service_id?: string | null;
          recipient_name?: string | null;
          recipient_email?: string | null;
          recipient_phone?: string | null;
          sender_message?: string | null;
          delivery_method?: "EMAIL" | "WHATSAPP" | "BOTH" | null;
          send_to?: "PURCHASER" | "RECIPIENT" | null;
          customer_id?: string;
          expired_at?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "orders_voucher_id_fkey";
            columns: ["voucher_id"];
            isOneToOne: false;
            referencedRelation: "vouchers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "orders_service_id_fkey";
            columns: ["service_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "orders_discount_code_id_fkey";
            columns: ["discount_code_id"];
            isOneToOne: false;
            referencedRelation: "discount_codes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "orders_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "orders_payment_provider_fkey";
            columns: ["payment_provider"];
            isOneToOne: false;
            referencedRelation: "payment_providers";
            referencedColumns: ["code"];
          }
        ];
      };
      order_items: {
        Row: {
          id: string;
          order_id: string;
          service_id: string;
          voucher_id: string | null;
          original_unit_price: number;
          discount_amount: number;
          final_unit_price: number;
          unit_price: number;
          recipient_name: string;
          recipient_email: string | null;
          recipient_phone: string | null;
          sender_message: string | null;
          delivery_method: "EMAIL" | "WHATSAPP" | "BOTH";
          send_to: "PURCHASER" | "RECIPIENT";
          sort_order: number;
          created_at: string;
          service_name: string;
          service_duration: number;
          promotion_id: string | null;
          promotion_name: string | null;
        };
        Insert: {
          id?: string;
          order_id: string;
          service_id: string;
          voucher_id?: string | null;
          original_unit_price: number;
          discount_amount?: number;
          final_unit_price: number;
          unit_price?: number;
          recipient_name: string;
          recipient_email?: string | null;
          recipient_phone?: string | null;
          sender_message?: string | null;
          delivery_method: "EMAIL" | "WHATSAPP" | "BOTH";
          send_to: "PURCHASER" | "RECIPIENT";
          sort_order?: number;
          created_at?: string;
          service_name?: string;
          service_duration?: number;
          promotion_id?: string | null;
          promotion_name?: string | null;
        };
        Update: {
          id?: string;
          order_id?: string;
          service_id?: string;
          voucher_id?: string | null;
          original_unit_price?: number;
          discount_amount?: number;
          final_unit_price?: number;
          unit_price?: number;
          recipient_name?: string;
          recipient_email?: string | null;
          recipient_phone?: string | null;
          sender_message?: string | null;
          delivery_method?: "EMAIL" | "WHATSAPP" | "BOTH";
          send_to?: "PURCHASER" | "RECIPIENT";
          sort_order?: number;
          created_at?: string;
          service_name?: string;
          service_duration?: number;
          promotion_id?: string | null;
          promotion_name?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_items_service_id_fkey";
            columns: ["service_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_items_voucher_id_fkey";
            columns: ["voucher_id"];
            isOneToOne: false;
            referencedRelation: "vouchers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_items_delivery_method_fkey";
            columns: ["delivery_method"];
            isOneToOne: false;
            referencedRelation: "delivery_methods";
            referencedColumns: ["code"];
          },
          {
            foreignKeyName: "order_items_promotion_id_fkey";
            columns: ["promotion_id"];
            isOneToOne: false;
            referencedRelation: "promotions";
            referencedColumns: ["id"];
          }
        ];
      };
      reviews: {
        Row: {
          id: string;
          voucher_id: string;
          rating: number;
          comment: string | null;
          customer_name: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          voucher_id: string;
          rating: number;
          comment?: string | null;
          customer_name: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          voucher_id?: string;
          rating?: number;
          comment?: string | null;
          customer_name?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "reviews_voucher_id_fkey";
            columns: ["voucher_id"];
            isOneToOne: false;
            referencedRelation: "vouchers";
            referencedColumns: ["id"];
          }
        ];
      };
      admins: {
        Row: {
          id: string;
          email: string;
          name: string;
          role: "SUPER_ADMIN" | "MANAGER" | "STAFF";
          created_at: string;
        };
        Insert: {
          id: string;
          email: string;
          name: string;
          role?: "SUPER_ADMIN" | "MANAGER" | "STAFF";
          created_at?: string;
        };
        Update: {
          id?: string;
          email?: string;
          name?: string;
          role?: "SUPER_ADMIN" | "MANAGER" | "STAFF";
          created_at?: string;
        };
        Relationships: [];
      };
      member_signup_qr: {
        Row: {
          id: string;
          token: string;
          created_by: string | null;
          created_at: string;
          revoked_at: string | null;
          revoked_by: string | null;
        };
        Insert: {
          id?: string;
          token?: string;
          created_by?: string | null;
          created_at?: string;
          revoked_at?: string | null;
          revoked_by?: string | null;
        };
        Update: {
          id?: string;
          token?: string;
          created_by?: string | null;
          created_at?: string;
          revoked_at?: string | null;
          revoked_by?: string | null;
        };
        Relationships: [];
      };
      members: {
        Row: {
          id: string;
          name: string;
          phone: string;
          birth_date: string;
          wa_consent: boolean;
          wa_consent_at: string | null;
          card_token: string;
          card_token_rotated_at: string | null;
          member_code: string;
          source: "cashier" | "self_signup";
          cycle_start: string;
          base_tier: number;
          signup_qr_id: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          customer_id: string;
        };
        Insert: {
          id?: string;
          name: string;
          phone: string;
          birth_date: string;
          wa_consent?: boolean;
          wa_consent_at?: string | null;
          card_token?: string;
          card_token_rotated_at?: string | null;
          member_code?: string;
          source: "cashier" | "self_signup";
          cycle_start?: string;
          base_tier?: number;
          signup_qr_id?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          customer_id?: string;
        };
        Update: {
          id?: string;
          name?: string;
          phone?: string;
          birth_date?: string;
          wa_consent?: boolean;
          wa_consent_at?: string | null;
          card_token?: string;
          card_token_rotated_at?: string | null;
          member_code?: string;
          source?: "cashier" | "self_signup";
          cycle_start?: string;
          base_tier?: number;
          signup_qr_id?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          customer_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "members_signup_qr_id_fkey";
            columns: ["signup_qr_id"];
            isOneToOne: false;
            referencedRelation: "member_signup_qr";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "members_base_tier_fkey";
            columns: ["base_tier"];
            isOneToOne: false;
            referencedRelation: "member_tiers";
            referencedColumns: ["tier"];
          },
          {
            foreignKeyName: "members_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          }
        ];
      };
      voucher_delivery_resends: {
        Row: {
          id: string;
          voucher_id: string;
          order_id: string;
          order_item_id: string | null;
          channel: "EMAIL" | "WHATSAPP_LINK";
          target_kind: "RECIPIENT" | "BUYER" | "CUSTOM";
          target_email: string | null;
          target_phone: string | null;
          save_as_recipient: boolean;
          previous_recipient_email: string | null;
          recipient_email_updated: boolean;
          status: "PENDING" | "SENT" | "FAILED" | "COPIED";
          provider_message_id: string | null;
          error: string | null;
          requested_by: string | null;
          requested_by_email: string | null;
          requested_by_role: string | null;
          created_at: string;
          finished_at: string | null;
          delivery_channel: string | null;
        };
        Insert: {
          id?: string;
          voucher_id: string;
          order_id: string;
          order_item_id?: string | null;
          channel: "EMAIL" | "WHATSAPP_LINK";
          target_kind: "RECIPIENT" | "BUYER" | "CUSTOM";
          target_email?: string | null;
          target_phone?: string | null;
          save_as_recipient?: boolean;
          previous_recipient_email?: string | null;
          recipient_email_updated?: boolean;
          status?: "PENDING" | "SENT" | "FAILED" | "COPIED";
          provider_message_id?: string | null;
          error?: string | null;
          requested_by?: string | null;
          requested_by_email?: string | null;
          requested_by_role?: string | null;
          created_at?: string;
          finished_at?: string | null;
        };
        Update: {
          id?: string;
          voucher_id?: string;
          order_id?: string;
          order_item_id?: string | null;
          channel?: "EMAIL" | "WHATSAPP_LINK";
          target_kind?: "RECIPIENT" | "BUYER" | "CUSTOM";
          target_email?: string | null;
          target_phone?: string | null;
          save_as_recipient?: boolean;
          previous_recipient_email?: string | null;
          recipient_email_updated?: boolean;
          status?: "PENDING" | "SENT" | "FAILED" | "COPIED";
          provider_message_id?: string | null;
          error?: string | null;
          requested_by?: string | null;
          requested_by_email?: string | null;
          requested_by_role?: string | null;
          created_at?: string;
          finished_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "voucher_delivery_resends_voucher_id_fkey";
            columns: ["voucher_id"];
            isOneToOne: false;
            referencedRelation: "vouchers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "voucher_delivery_resends_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "voucher_delivery_resends_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: false;
            referencedRelation: "order_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "voucher_delivery_resends_delivery_channel_fkey";
            columns: ["delivery_channel"];
            isOneToOne: false;
            referencedRelation: "delivery_channels";
            referencedColumns: ["code"];
          }
        ];
      };
      member_stamp_audit: {
        Row: {
          id: string;
          member_id: string;
          stamp_id: string;
          action: "void" | "service" | "visit_date" | "add_past";
          old_value: string | null;
          new_value: string | null;
          service_name: string;
          visit_date: string;
          cycle_start: string;
          reason: string | null;
          details: Json;
          changed_by: string | null;
          changed_by_email: string | null;
          changed_by_role: string | null;
          created_at: string;
          period_id: string;
        };
        Insert: {
          id?: string;
          member_id: string;
          stamp_id: string;
          action: "void" | "service" | "visit_date" | "add_past";
          old_value?: string | null;
          new_value?: string | null;
          service_name: string;
          visit_date: string;
          cycle_start: string;
          reason?: string | null;
          details?: Json;
          changed_by?: string | null;
          changed_by_email?: string | null;
          changed_by_role?: string | null;
          created_at?: string;
          period_id?: string;
        };
        Update: {
          id?: string;
          member_id?: string;
          stamp_id?: string;
          action?: "void" | "service" | "visit_date" | "add_past";
          old_value?: string | null;
          new_value?: string | null;
          service_name?: string;
          visit_date?: string;
          cycle_start?: string;
          reason?: string | null;
          details?: Json;
          changed_by?: string | null;
          changed_by_email?: string | null;
          changed_by_role?: string | null;
          created_at?: string;
          period_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "member_stamp_audit_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_stamp_audit_stamp_id_fkey";
            columns: ["stamp_id"];
            isOneToOne: false;
            referencedRelation: "member_stamps";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_stamp_audit_period_id_fkey";
            columns: ["period_id"];
            isOneToOne: false;
            referencedRelation: "member_periods";
            referencedColumns: ["id"];
          }
        ];
      };
      member_profile_audit: {
        Row: {
          id: string;
          member_id: string;
          changed_by: string | null;
          changed_by_email: string | null;
          changed_by_role: string | null;
          field: "name" | "phone" | "birth_date" | "wa_consent";
          old_value: string | null;
          new_value: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          member_id: string;
          changed_by?: string | null;
          changed_by_email?: string | null;
          changed_by_role?: string | null;
          field: "name" | "phone" | "birth_date" | "wa_consent";
          old_value?: string | null;
          new_value?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          member_id?: string;
          changed_by?: string | null;
          changed_by_email?: string | null;
          changed_by_role?: string | null;
          field?: "name" | "phone" | "birth_date" | "wa_consent";
          old_value?: string | null;
          new_value?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "member_profile_audit_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          }
        ];
      };
      member_stamps: {
        Row: {
          id: string;
          member_id: string;
          cycle_start: string;
          visit_date: string;
          service_id: string | null;
          service_name: string;
          created_by: string;
          created_at: string;
          voided_at: string | null;
          voided_by: string | null;
          period_id: string;
          visit_id: string;
          visit_position: number;
        };
        Insert: {
          id?: string;
          member_id: string;
          cycle_start: string;
          visit_date: string;
          service_id?: string | null;
          service_name: string;
          created_by: string;
          created_at?: string;
          voided_at?: string | null;
          voided_by?: string | null;
          period_id?: string;
          visit_id?: string;
          visit_position: number;
        };
        Update: {
          id?: string;
          member_id?: string;
          cycle_start?: string;
          visit_date?: string;
          service_id?: string | null;
          service_name?: string;
          created_by?: string;
          created_at?: string;
          voided_at?: string | null;
          voided_by?: string | null;
          period_id?: string;
          visit_id?: string;
          visit_position?: number;
        };
        Relationships: [
          {
            foreignKeyName: "member_stamps_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_stamps_service_id_fkey";
            columns: ["service_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_stamps_period_id_fkey";
            columns: ["period_id"];
            isOneToOne: false;
            referencedRelation: "member_periods";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_stamps_visit_id_fkey";
            columns: ["visit_id"];
            isOneToOne: false;
            referencedRelation: "member_visits";
            referencedColumns: ["id"];
          }
        ];
      };
      member_rewards: {
        Row: {
          milestone: number;
          name: string | null;
          note: string | null;
          updated_by: string | null;
          updated_at: string;
        };
        Insert: {
          milestone: number;
          name?: string | null;
          note?: string | null;
          updated_by?: string | null;
          updated_at?: string;
        };
        Update: {
          milestone?: number;
          name?: string | null;
          note?: string | null;
          updated_by?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      member_reward_claims: {
        Row: {
          id: string;
          member_id: string;
          cycle_start: string;
          milestone: number;
          reward_name: string;
          service_name: string | null;
          claimed_by: string;
          claimed_at: string;
          service_id: string | null;
          period_id: string;
        };
        Insert: {
          id?: string;
          member_id: string;
          cycle_start: string;
          milestone: number;
          reward_name: string;
          service_name?: string | null;
          claimed_by: string;
          claimed_at?: string;
          service_id?: string | null;
          period_id?: string;
        };
        Update: {
          id?: string;
          member_id?: string;
          cycle_start?: string;
          milestone?: number;
          reward_name?: string;
          service_name?: string | null;
          claimed_by?: string;
          claimed_at?: string;
          service_id?: string | null;
          period_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "member_reward_claims_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_reward_claims_milestone_fkey";
            columns: ["milestone"];
            isOneToOne: false;
            referencedRelation: "member_rewards";
            referencedColumns: ["milestone"];
          },
          {
            foreignKeyName: "member_reward_claims_period_id_fkey";
            columns: ["period_id"];
            isOneToOne: false;
            referencedRelation: "member_periods";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_reward_claims_service_id_fkey";
            columns: ["service_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          }
        ];
      };
      member_birthday_redemptions: {
        Row: {
          id: string;
          member_id: string;
          birthday_year: number;
          service_name: string | null;
          redeemed_by: string;
          redeemed_at: string;
          service_id: string | null;
        };
        Insert: {
          id?: string;
          member_id: string;
          birthday_year: number;
          service_name?: string | null;
          redeemed_by: string;
          redeemed_at?: string;
          service_id?: string | null;
        };
        Update: {
          id?: string;
          member_id?: string;
          birthday_year?: number;
          service_name?: string | null;
          redeemed_by?: string;
          redeemed_at?: string;
          service_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "member_birthday_redemptions_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_birthday_redemptions_service_id_fkey";
            columns: ["service_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          }
        ];
      };
      member_followup_due: {
        Row: {
          member_id: string;
          stage: "day30" | "day60" | "day90" | "day120" | "birthday";
          anchor_date: string;
          computed_on: string;
        };
        Insert: {
          member_id: string;
          stage: "day30" | "day60" | "day90" | "day120" | "birthday";
          anchor_date: string;
          computed_on: string;
        };
        Update: {
          member_id?: string;
          stage?: "day30" | "day60" | "day90" | "day120" | "birthday";
          anchor_date?: string;
          computed_on?: string;
        };
        Relationships: [
          {
            foreignKeyName: "member_followup_due_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          }
        ];
      };
      member_followups: {
        Row: {
          id: string;
          member_id: string;
          stage: "day30" | "day60" | "day90" | "day120" | "birthday";
          anchor_date: string;
          marked_by: string | null;
          marked_at: string | null;
        };
        Insert: {
          id?: string;
          member_id: string;
          stage: "day30" | "day60" | "day90" | "day120" | "birthday";
          anchor_date: string;
          marked_by?: string | null;
          marked_at?: string | null;
        };
        Update: {
          id?: string;
          member_id?: string;
          stage?: "day30" | "day60" | "day90" | "day120" | "birthday";
          anchor_date?: string;
          marked_by?: string | null;
          marked_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "member_followups_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_followups_stage_fkey";
            columns: ["stage"];
            isOneToOne: false;
            referencedRelation: "followup_stages";
            referencedColumns: ["stage"];
          }
        ];
      };
      site_settings: {
        Row: {
          description: string | null
          key: string
          updated_at: string
          value: string
        }
        Insert: {
          description?: string | null
          key: string
          updated_at?: string
          value: string
        }
        Update: {
          description?: string | null
          key?: string
          updated_at?: string
          value?: string
        }
        Relationships: []
      };
      testimonials: {
        Row: {
          created_at: string
          for_text: string
          id: string
          initials: string
          is_active: boolean
          location: string
          name: string
          quote: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          for_text: string
          id?: string
          initials: string
          is_active?: boolean
          location: string
          name: string
          quote: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          for_text?: string
          id?: string
          initials?: string
          is_active?: boolean
          location?: string
          name?: string
          quote?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      };
      scalev_webhook_events: {
        Row: {
          id: string;
          provider: string;
          event_type: string;
          external_event_hash: string;
          signature: string | null;
          payload: Json | null;
          order_id: string | null;
          scalev_order_pk: string | null;
          scalev_order_id: string | null;
          scalev_pg_reference_id: string | null;
          payment_status: string | null;
          processing_status: string;
          processing_message: string | null;
          processed_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          provider?: string;
          event_type: string;
          external_event_hash: string;
          signature?: string | null;
          payload?: Json | null;
          order_id?: string | null;
          scalev_order_pk?: string | null;
          scalev_order_id?: string | null;
          scalev_pg_reference_id?: string | null;
          payment_status?: string | null;
          processing_status?: string;
          processing_message?: string | null;
          processed_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          provider?: string;
          event_type?: string;
          external_event_hash?: string;
          signature?: string | null;
          payload?: Json | null;
          order_id?: string | null;
          scalev_order_pk?: string | null;
          scalev_order_id?: string | null;
          scalev_pg_reference_id?: string | null;
          payment_status?: string | null;
          processing_status?: string;
          processing_message?: string | null;
          processed_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "scalev_webhook_events_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "scalev_webhook_events_provider_fkey";
            columns: ["provider"];
            isOneToOne: false;
            referencedRelation: "payment_providers";
            referencedColumns: ["code"];
          }
        ];
      };
      panel_stamp_receipts: {
        Row: {
          receipt_key: string;
          member_id: string;
          service_id: string | null;
          requested_count: number;
          stamp_ids: string[];
          result: Json;
          created_by: string;
          created_at: string;
        };
        Insert: {
          receipt_key: string;
          member_id: string;
          service_id?: string | null;
          requested_count: number;
          stamp_ids?: string[];
          result: Json;
          created_by: string;
          created_at?: string;
        };
        Update: {
          receipt_key?: string;
          member_id?: string;
          service_id?: string | null;
          requested_count?: number;
          stamp_ids?: string[];
          result?: Json;
          created_by?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "panel_stamp_receipts_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "panel_stamp_receipts_service_id_fkey";
            columns: ["service_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          }
        ];
      };
    };
    Views: {
      customer_overview: {
        Row: {
          id: string;
          phone: string;
          name: string;
          email: string | null;
          created_at: string;
          order_count: number;
          paid_order_count: number;
          total_spent: number;
          last_order_at: string | null;
          member_id: string | null;
          member_code: string | null;
        };
        Relationships: [];
      };
      member_status: {
        Row: {
          member_id: string;
          customer_id: string;
          member_code: string;
          phone: string;
          name: string;
          cycle_start: string;
          base_tier: number;
          stamp_count: number;
          effective_tier: number;
          tier_name: string;
          benefit_label: string | null;
          last_visit_at: string | null;
        };
        Relationships: [];
      };
      order_overview: {
        Row: {
          id: string;
          payment_order_id: string;
          customer_id: string;
          customer_name: string;
          customer_email: string;
          customer_phone: string;
          payment_status: Database["public"]["Enums"]["payment_status"];
          subtotal_amount: number;
          discount_amount: number;
          total_amount: number;
          created_at: string;
          expired_at: string | null;
          archived_at: string | null;
          provider: string;
          method_group: string;
          method_code: string | null;
          sub_method_code: string | null;
          provider_order_id: string | null;
          provider_order_number: string | null;
          provider_transaction_id: string | null;
          paid_at: string | null;
          discount_code: string | null;
          item_count: number;
          first_service_name: string | null;
        };
        Relationships: [];
      };
      service_catalog: {
        Row: {
          id: string;
          name: string;
          description: string | null;
          duration: number;
          kind: string;
          image_url: string | null;
          is_active: boolean;
          created_at: string;
          base_price: number;
          price: number;
          compare_at_price: number | null;
          promotion_id: string | null;
          promotion_name: string | null;
          promotion_ends_at: string | null;
          category_id: string;
          category_slug: string;
          category_name: string;
          category_is_active: boolean;
          location_id: string | null;
          location_name: string | null;
          session_count: number;
        };
        Relationships: [];
      };
      voucher_history: {
        Row: {
          id: string;
          seq: number;
          voucher_id: string;
          event_type: string;
          occurred_at: string;
          recorded_at: string;
          source: string;
          receipt_key: string | null;
          reason: string | null;
          old_expiry_date: string | null;
          new_expiry_date: string | null;
          actor_name: string;
          actor_kind: string;
          session_position: number | null;
          treatment_name: string | null;
        };
        Relationships: [];
      };
      voucher_overview: {
        Row: {
          id: string;
          code: string;
          service_id: string;
          service_name: string;
          service_duration: number;
          image_url: string | null;
          recipient_name: string;
          recipient_email: string | null;
          sender_name: string;
          sender_message: string | null;
          purchase_date: string;
          expiry_date: string;
          created_at: string;
          list_amount: number;
          paid_amount: number | null;
          is_redeemed: boolean;
          redeemed_at: string | null;
          session_count: number;
          redeemed_session_count: number;
          voided_at: string | null;
          void_reason: string | null;
          archived_at: string | null;
          status: string;
          order_item_id: string | null;
          order_id: string | null;
          payment_order_id: string | null;
          customer_id: string | null;
          promotion_name: string | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      admin_set_order_status: {
        Args: {
          p_order_id: string | null;
          p_status: Database["public"]["Enums"]["payment_status"] | null;
          p_actor_id: string | null;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      create_checkout_order: {
        Args: {
          p_order: Json | null;
          p_items: Json | null;
        };
        Returns: Json;
      };
      ensure_panel_actor: {
        Args: {
          p_panel_id: string | null;
          p_name: string | null;
          p_role: string | null;
        };
        Returns: string;
      };
      expire_stale_orders: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      extend_voucher: {
        Args: {
          p_voucher_id: string | null;
          p_days: number | null;
          p_actor_id: string | null;
        };
        Returns: Json;
      };
      get_voucher_status_counts: {
        Args: Record<PropertyKey, never>;
        Returns: {
          active: number;
          redeemed: number;
          expired: number;
          voided: number;
          archived: number;
        }[];
      };
      issue_order_vouchers: {
        Args: {
          p_order_id: string | null;
        };
        Returns: Database["public"]["Tables"]["vouchers"]["Row"][];
      };
      list_panel_receipts: {
        Args: {
          p_member_id: string | null;
          p_limit?: number | null;
        };
        Returns: {
          receipt_key: string;
          stamp_ids: string[];
          created_at: string;
        }[];
      };
      member_claim_reward_for_service: {
        Args: {
          p_member_id: string | null;
          p_milestone: number | null;
          p_service_id: string | null;
          p_admin_id: string | null;
          p_expected_name: string | null;
          p_service_name?: string | null;
        };
        Returns: Json;
      };
      member_redeem_birthday_for_service: {
        Args: {
          p_member_id: string | null;
          p_service_id: string | null;
          p_admin_id: string | null;
          p_service_name?: string | null;
        };
        Returns: Json;
      };
      redeem_voucher: {
        Args: {
          p_code: string | null;
          p_actor_id: string | null;
          p_source?: string | null;
          p_redeemed_at?: string | null;
          p_receipt_key?: string | null;
          p_session_id?: string | null;
        };
        Returns: Json;
      };
      refresh_service_prices: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      restore_voucher: {
        Args: {
          p_code: string | null;
          p_actor_id: string | null;
          p_redeemed_at: string | null;
          p_receipt_key: string | null;
        };
        Returns: Json;
      };
      save_promotion: {
        Args: {
          p_id: string | null;
          p_name: string | null;
          p_starts_at: string | null;
          p_ends_at: string | null;
          p_is_active: boolean | null;
          p_prices: Json | null;
          p_actor_id: string | null;
        };
        Returns: string;
      };
      save_service_components: {
        Args: {
          p_service_id: string | null;
          p_components: Json | null;
        };
        Returns: undefined;
      };
      service_session_plan: {
        Args: {
          p_service_id: string | null;
        };
        Returns: {
          sort_order: number;
          component_id: string;
          treatment_name: string;
          duration: number;
          quantity: number;
          unit_value: number;
        }[];
      };
      set_order_archived: {
        Args: {
          p_order_id: string | null;
          p_archived: boolean | null;
          p_actor_id: string | null;
        };
        Returns: Json;
      };
      set_voucher_archived: {
        Args: {
          p_voucher_id: string | null;
          p_archived: boolean | null;
          p_actor_id: string | null;
        };
        Returns: Json;
      };
      submit_voucher_review: {
        Args: {
          p_code: string | null;
          p_rating: number | null;
          p_comment: string | null;
          p_customer_name: string | null;
        };
        Returns: Json;
      };
      void_voucher: {
        Args: {
          p_voucher_id: string | null;
          p_actor_id: string | null;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      hard_delete_voucher: {
        Args: {
          target_voucher_id: string;
        };
        Returns: {
          success: boolean;
          message: string;
          detached_order_count: number;
          deleted_review_count: number;
          deleted_voucher_count: number;
        }[];
      };
      hard_delete_orders: {
        Args: {
          order_ids?: string[] | null;
        };
        Returns: {
          success: boolean;
          message: string;
          deleted_order_count: number;
          deleted_voucher_count: number;
          deleted_review_count: number;
          deleted_webhook_event_count: number;
        }[];
      };
      claim_voucher_deliveries: {
        Args: {
          p_order_id: string | null;
          p_order_item_id: string | null;
          p_voucher_id: string;
          p_channels: Database["public"]["Enums"]["voucher_delivery_channel"][];
        };
        Returns: {
          id: string;
          channel: Database["public"]["Enums"]["voucher_delivery_channel"];
          claim_token: string;
        }[];
      };
      finalize_voucher_delivery_sent: {
        Args: { p_delivery_id: string; p_claim_token: string };
        Returns: boolean;
      };
      finalize_voucher_delivery_failed: {
        Args: {
          p_delivery_id: string;
          p_claim_token: string;
          p_error: string;
        };
        Returns: boolean;
      };
      finalize_voucher_delivery_handoff_required: {
        Args: {
          p_delivery_id: string;
          p_claim_token: string;
          p_handoff_url: string;
        };
        Returns: boolean;
      };
      get_admin_dashboard_aggregates: {
        Args: Record<PropertyKey, never>;
        Returns: {
          total_revenue: number;
          active_vouchers: number;
          redeemed_vouchers: number;
          expired_vouchers: number;
          total_orders: number;
          total_vouchers: number;
          total_reviews: number;
          average_rating: number;
          bucket_date: string;
          bucket_revenue: number;
          bucket_orders: number;
        }[];
      };
      search_admin_orders: {
        Args: {
          search_query: string;
        };
        Returns: Database["public"]["Tables"]["orders"]["Row"][];
      };
      list_admin_buyers: {
        Args: {
          search_query: string;
        };
        Returns: {
          phone: string;
          customer_name: string;
          customer_email: string;
          order_count: number;
          voucher_count: number;
          last_order_at: string;
          other_names: string[];
        }[];
      };
      list_admin_buyer_orders: {
        Args: {
          buyer_phone: string;
        };
        Returns: Database["public"]["Tables"]["orders"]["Row"][];
      };
      generate_voucher_code: {
        Args: Record<PropertyKey, never>;
        Returns: string;
      };
      is_admin: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      is_super_admin: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      reserve_discount_redemption: {
        Args: {
          p_discount_amount: number;
          p_discount_code_id: string;
          p_final_total_amount: number;
          p_order_id: string;
          p_customer_email_normalized: string;
          p_customer_phone_normalized: string;
          p_subtotal_amount: number;
        };
        Returns: {
          success: boolean;
          reason: string | null;
          message: string | null;
          redemption_id: string | null;
        }[];
      };
      member_roll_cycle: {
        Args: { p_member_id: string };
        Returns: Database["public"]["Tables"]["members"]["Row"];
      };
      member_add_stamp: {
        Args: {
          p_member_id: string;
          p_service_id: string;
          p_admin_id: string;
          p_confirm_same_day: boolean;
        };
        Returns: Json;
      };
      panel_member_dashboard: {
        Args: { p_near_limit: number; p_frequent_limit: number; p_new_member_limit: number };
        Returns: Json;
      };
      panel_add_stamps: {
        Args: {
          p_member_id: string;
          p_service_id: string;
          p_actor_id: string;
          p_count: number;
          p_receipt_key: string;
        };
        Returns: Json;
      };
      member_void_stamp: {
        Args: { p_stamp_id: string; p_admin_id: string };
        Returns: Json;
      };
      member_claim_reward: {
        Args: {
          p_member_id: string;
          p_milestone: number;
          p_service_name: string;
          p_admin_id: string;
          p_expected_name: string;
        };
        Returns: Json;
      };
      member_void_claim: {
        Args: { p_claim_id: string; p_admin_id: string };
        Returns: Json;
      };
      member_redeem_birthday: {
        Args: {
          p_member_id: string;
          p_service_name: string;
          p_admin_id: string;
        };
        Returns: Json;
      };
      list_member_followups: {
        Args: Record<PropertyKey, never>;
        Returns: {
          member_id: string;
          name: string;
          phone: string;
          stage: string;
          anchor_date: string;
          last_service_name: string;
          stamp_count: number;
          effective_tier: number;
          days_since: number;
        }[];
      };
      get_member_summary: {
        Args: { p_member_id: string };
        Returns: Json;
      };
      voucher_resend_begin: {
        Args: {
          p_voucher_id: string;
          p_order_id: string;
          p_channel: "EMAIL" | "WHATSAPP_LINK";
          p_target_kind: "RECIPIENT" | "BUYER" | "CUSTOM";
          p_target_email: string | null;
          p_target_phone: string | null;
          p_save_as_recipient: boolean;
          p_requested_by: string;
          p_requested_by_email: string | null;
          p_requested_by_role: string | null;
        };
        Returns: Json;
      };
      voucher_resend_finish: {
        Args: {
          p_resend_id: string;
          p_sent: boolean;
          p_provider_message_id: string | null;
          p_error: string | null;
        };
        Returns: Json;
      };
      member_correct_void_stamp: {
        Args: {
          p_stamp_id: string;
          p_confirm_claimed: boolean;
          p_reason: string | null;
          p_changed_by: string;
          p_changed_by_email: string | null;
          p_changed_by_role: string | null;
        };
        Returns: Json;
      };
      member_correct_stamp_service: {
        Args: {
          p_stamp_id: string;
          p_service_id: string;
          p_reason: string | null;
          p_changed_by: string;
          p_changed_by_email: string | null;
          p_changed_by_role: string | null;
        };
        Returns: Json;
      };
      member_correct_stamp_date: {
        Args: {
          p_stamp_id: string;
          p_visit_date: string;
          p_confirm_same_day: boolean;
          p_reason: string | null;
          p_changed_by: string;
          p_changed_by_email: string | null;
          p_changed_by_role: string | null;
        };
        Returns: Json;
      };
      member_add_past_stamp: {
        Args: {
          p_member_id: string;
          p_service_id: string;
          p_visit_date: string;
          p_confirm_same_day: boolean;
          p_reason: string | null;
          p_changed_by: string;
          p_changed_by_email: string | null;
          p_changed_by_role: string | null;
        };
        Returns: Json;
      };
      list_member_stamp_history: {
        Args: { p_member_id: string };
        Returns: Json;
      };
      member_update_profile: {
        Args: {
          p_member_id: string;
          p_name: string;
          p_phone: string;
          p_birth_date: string;
          p_wa_consent: boolean;
          p_changed_by: string;
          p_changed_by_email: string | null;
          p_changed_by_role: string | null;
        };
        Returns: Json;
      };
      list_recent_members: {
        Args: { p_limit: number };
        Returns: {
          id: string;
          name: string;
          source: string;
          created_at: string;
          stamp_count: number;
          last_stamp_at: string | null;
          last_stamp_service: string | null;
          last_claim_at: string | null;
          last_claim_name: string | null;
        }[];
      };
      list_admin_members: {
        Args: {
          p_query: string;
          p_phone_exact: string | null;
          p_phone_fragments: string[];
          p_tier: number | null;
          p_page: number;
          p_page_size: number | null;
        };
        Returns: {
          id: string;
          name: string;
          phone: string;
          effective_tier: number;
          stamp_count: number;
          last_visit_at: string | null;
          created_at: string;
          next_milestone: number | null;
          next_reward_name: string | null;
          wa_consent: boolean;
          total_count: number;
          page: number;
        }[];
      };
      list_admin_member_follow_up: {
        Args: { p_near_limit: number; p_frequent_limit: number };
        Returns: {
          follow_up_group: "near" | "frequent";
          id: string;
          name: string;
          phone: string;
          effective_tier: number;
          stamp_count: number;
          last_visit_at: string | null;
          created_at: string;
          next_milestone: number | null;
          next_reward_name: string | null;
          wa_consent: boolean;
        }[];
      };
      member_reward_reached_counts: {
        Args: Record<PropertyKey, never>;
        Returns: {
          milestone: number;
          reached_count: number;
        }[];
      };
      member_regenerate_signup_qr: {
        Args: { p_admin_id: string };
        Returns: Database["public"]["Tables"]["member_signup_qr"]["Row"];
      };
      member_rotate_card_token: {
        Args: { p_member_id: string; p_admin_id: string };
        Returns: string;
      };
      member_save_rewards: {
        Args: { p_admin_id: string; p_rows: Json };
        Returns: Json;
      };
      member_followup_is_due: {
        Args: { p_member_id: string; p_stage: string; p_anchor_date: string };
        Returns: boolean;
      };
      member_birthday_discount_available: {
        Args: { p_member_id: string };
        Returns: boolean;
      };
      member_self_signup: {
        Args: {
          p_qr_token: string;
          p_name: string;
          p_phone: string;
          p_birth_date: string;
          p_wa_consent: boolean;
        };
        Returns: Json;
      };
      member_nightly_maintenance: {
        Args: Record<PropertyKey, never>;
        Returns: undefined;
      };
      transition_order_payment_state: {
        Args: {
          p_order_id: string;
          p_target_status: Database["public"]["Enums"]["payment_status"];
          p_provider: string;
          p_provider_event_at: string;
          p_provider_event_at_is_fallback?: boolean;
          p_expected_version?: number | null;
          p_transaction_id?: string | null;
          p_payment_type?: string | null;
          p_transaction_time?: string | null;
          p_payment_link?: string | null;
          p_scalev_order_pk?: string | null;
          p_scalev_order_id?: string | null;
          p_scalev_pg_reference_id?: string | null;
          p_scalev_payment_method?: string | null;
          p_scalev_sub_payment_method?: string | null;
          p_scalev_store_unique_id?: string | null;
          p_scalev_raw_status?: string | null;
          p_scalev_raw_payment_status?: string | null;
          p_scalev_last_checked_at?: string | null;
        };
        Returns: {
          accepted: boolean;
          changed: boolean;
          reason: string;
          previous_status:
            | Database["public"]["Enums"]["payment_status"]
            | null;
          current_status:
            | Database["public"]["Enums"]["payment_status"]
            | null;
          state_version: number | null;
        }[];
      };
    };
    Enums: {
      service_category: "MASSAGE" | "FACIAL" | "BODY_TREATMENT" | "PACKAGE";
      payment_method: "CREDIT_CARD" | "BANK_TRANSFER" | "E_WALLET";
      payment_status: "PENDING" | "COMPLETED" | "FAILED" | "REFUNDED";
      admin_role: "SUPER_ADMIN" | "MANAGER" | "STAFF";
      voucher_delivery_channel: "EMAIL" | "WHATSAPP" | "EMAIL_BUYER_COPY";
      voucher_delivery_status:
        | "PENDING"
        | "PROCESSING"
        | "SENT"
        | "FAILED"
        | "HANDOFF_REQUIRED";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

// Helper types for easier usage
export type Service = Database["public"]["Tables"]["services"]["Row"];
export type ServiceInsert = Database["public"]["Tables"]["services"]["Insert"];
export type ServiceUpdate = Database["public"]["Tables"]["services"]["Update"];

export type Voucher = Database["public"]["Tables"]["vouchers"]["Row"];
export type VoucherInsert = Database["public"]["Tables"]["vouchers"]["Insert"];
export type VoucherUpdate = Database["public"]["Tables"]["vouchers"]["Update"];

export type VoucherDeliveryOutbox =
  Database["public"]["Tables"]["voucher_delivery_outbox"]["Row"];
export type VoucherDeliveryOutboxInsert =
  Database["public"]["Tables"]["voucher_delivery_outbox"]["Insert"];
export type VoucherDeliveryOutboxUpdate =
  Database["public"]["Tables"]["voucher_delivery_outbox"]["Update"];

export type Order = Database["public"]["Tables"]["orders"]["Row"];
export type OrderInsert = Database["public"]["Tables"]["orders"]["Insert"];
export type OrderUpdate = Database["public"]["Tables"]["orders"]["Update"];

/** Without the deprecated normalized_code column. */
export type DiscountCode = Omit<Database["public"]["Tables"]["discount_codes"]["Row"], "normalized_code">;
export type DiscountCodeInsert = Database["public"]["Tables"]["discount_codes"]["Insert"];
export type DiscountCodeUpdate = Database["public"]["Tables"]["discount_codes"]["Update"];

export type DiscountCodeRedemption =
  Database["public"]["Tables"]["discount_code_redemptions"]["Row"];
export type DiscountCodeRedemptionInsert =
  Database["public"]["Tables"]["discount_code_redemptions"]["Insert"];
export type DiscountCodeRedemptionUpdate =
  Database["public"]["Tables"]["discount_code_redemptions"]["Update"];

export type OrderItem = Database["public"]["Tables"]["order_items"]["Row"];
export type OrderItemInsert = Database["public"]["Tables"]["order_items"]["Insert"];
export type OrderItemUpdate = Database["public"]["Tables"]["order_items"]["Update"];

export type Review = Database["public"]["Tables"]["reviews"]["Row"];
export type ReviewInsert = Database["public"]["Tables"]["reviews"]["Insert"];
export type ReviewUpdate = Database["public"]["Tables"]["reviews"]["Update"];

export type Admin = Database["public"]["Tables"]["admins"]["Row"];
export type AdminInsert = Database["public"]["Tables"]["admins"]["Insert"];
export type AdminUpdate = Database["public"]["Tables"]["admins"]["Update"];

export type ScalevWebhookEvent =
  Database["public"]["Tables"]["scalev_webhook_events"]["Row"];
export type ScalevWebhookEventInsert =
  Database["public"]["Tables"]["scalev_webhook_events"]["Insert"];
export type ScalevWebhookEventUpdate =
  Database["public"]["Tables"]["scalev_webhook_events"]["Update"];

export type Member = Database["public"]["Tables"]["members"]["Row"];
export type MemberInsert = Database["public"]["Tables"]["members"]["Insert"];
export type MemberStamp = Database["public"]["Tables"]["member_stamps"]["Row"];
export type MemberReward = Database["public"]["Tables"]["member_rewards"]["Row"];
export type MemberRewardClaim =
  Database["public"]["Tables"]["member_reward_claims"]["Row"];
export type MemberFollowup =
  Database["public"]["Tables"]["member_followups"]["Row"];
export type MemberSignupQr =
  Database["public"]["Tables"]["member_signup_qr"]["Row"];

export type SiteSetting = Database["public"]["Tables"]["site_settings"]["Row"];
export type SiteSettingInsert = Database["public"]["Tables"]["site_settings"]["Insert"];
export type SiteSettingUpdate = Database["public"]["Tables"]["site_settings"]["Update"];

export type Testimonial = Database["public"]["Tables"]["testimonials"]["Row"];
export type TestimonialInsert = Database["public"]["Tables"]["testimonials"]["Insert"];
export type TestimonialUpdate = Database["public"]["Tables"]["testimonials"]["Update"];


export type ServiceCategory = Database["public"]["Enums"]["service_category"];
export type PaymentMethod = Database["public"]["Enums"]["payment_method"];
export type PaymentStatus = Database["public"]["Enums"]["payment_status"];
export type AdminRole = Database["public"]["Enums"]["admin_role"];
export type VoucherDeliveryChannel =
  Database["public"]["Enums"]["voucher_delivery_channel"];
export type VoucherDeliveryStatus =
  Database["public"]["Enums"]["voucher_delivery_status"];

// Joined types for frontend use
export type VoucherWithService = Voucher & {
  services: Service;
};

export type OrderWithVoucher = Order & {
  services: Service | null;
  vouchers: VoucherWithService | null;
};

export type OrderWithVoucherItems = Order & {
  vouchers: VoucherWithService | null;
  order_items: OrderItemWithService[];
};

// Order with service (for pending orders before voucher creation)
export type OrderWithService = Order & {
  services: Service | null;
};

export type OrderItemWithService = OrderItem & {
  services: Service;
  vouchers?: Voucher | null;
};

export type OrderWithItems = Order & {
  services: Service | null;
  vouchers: VoucherWithService | null;
  order_items: OrderItemWithService[];
};
