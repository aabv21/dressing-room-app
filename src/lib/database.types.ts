
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "app_config": {
                  Row: {
                    "apple_web_sign_in": boolean,"captcha_site_key": string | null,"connector": boolean,"email_change_enabled": boolean,"household": boolean,"id": boolean,"min_app_version": string,"polls": boolean,"studio_photo": boolean,"try_on": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "apple_web_sign_in"?: boolean,"captcha_site_key"?: string | null,"connector"?: boolean,"email_change_enabled"?: boolean,"household"?: boolean,"id"?: boolean,"min_app_version": string,"polls"?: boolean,"studio_photo"?: boolean,"try_on"?: boolean
                  }
                  Update: {
                    "apple_web_sign_in"?: boolean,"captcha_site_key"?: string | null,"connector"?: boolean,"email_change_enabled"?: boolean,"household"?: boolean,"id"?: boolean,"min_app_version"?: string,"polls"?: boolean,"studio_photo"?: boolean,"try_on"?: boolean
                  }
                  Relationships: [
                    
                  ]
                },"apple_tokens": {
                  Row: {
                    "client_kind": string,"created_at": string,"refresh_token": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "client_kind"?: string,"created_at"?: string,"refresh_token": string,"user_id": string
                  }
                  Update: {
                    "client_kind"?: string,"created_at"?: string,"refresh_token"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"challenges": {
                  Row: {
                    "completed_at": string | null,"created_at": string,"ended_at": string | null,"ends_on": string,"id": string,"kind": Database["public"]['Enums']["challenge_kind"],"paused_at": string | null,"starts_on": string,"target": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "completed_at"?: string | null,"created_at"?: string,"ended_at"?: string | null,"ends_on": string,"id"?: string,"kind": Database["public"]['Enums']["challenge_kind"],"paused_at"?: string | null,"starts_on": string,"target": number,"user_id"?: string
                  }
                  Update: {
                    "completed_at"?: string | null,"created_at"?: string,"ended_at"?: string | null,"ends_on"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["challenge_kind"],"paused_at"?: string | null,"starts_on"?: string,"target"?: number,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"client_error_drops": {
                  Row: {
                    "count": number,"hour": string,"reason": string
                  }
                  ComputedFields: never
                  Insert: {
                    "count": number,"hour": string,"reason": string
                  }
                  Update: {
                    "count"?: number,"hour"?: string,"reason"?: string
                  }
                  Relationships: [
                    
                  ]
                },"client_errors": {
                  Row: {
                    "app_version": string | null,"created_at": string,"id": number,"message": string,"platform": string | null,"route": string | null,"stack": string | null,"update_id": string | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "app_version"?: string | null,"created_at"?: string,"id"?: never,"message": string,"platform"?: string | null,"route"?: string | null,"stack"?: string | null,"update_id"?: string | null,"user_id"?: string | null
                  }
                  Update: {
                    "app_version"?: string | null,"created_at"?: string,"id"?: never,"message"?: string,"platform"?: string | null,"route"?: string | null,"stack"?: string | null,"update_id"?: string | null,"user_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"dismissed_outfits": {
                  Row: {
                    "created_at": string,"outfit_key": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"outfit_key": string,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"outfit_key"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"for_you_cache": {
                  Row: {
                    "cache_key": string,"created_at": string,"result": NonNullable<Json>,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cache_key": string,"created_at"?: string,"result": NonNullable<Json>,"user_id": string
                  }
                  Update: {
                    "cache_key"?: string,"created_at"?: string,"result"?: NonNullable<Json>,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"garments": {
                  Row: {
                    "brand": string | null,"category": Database["public"]['Enums']["garment_category"] | null,"colors": (Database["public"]['Enums']["garment_color"])[],"count_from": string,"counted_since": string,"created_at": string,"currency": string | null,"extraction_status": Database["public"]['Enums']["extraction_status"],"fit": Database["public"]['Enums']["garment_fit"] | null,"formality": number | null,"id": string,"last_worn_at": string | null,"laundry_wear_id": string | null,"left_at": string | null,"lent_to": string | null,"material": Database["public"]['Enums']["garment_material"] | null,"notes": string | null,"occasions": (Database["public"]['Enums']["occasion"])[],"pattern": Database["public"]['Enums']["garment_pattern"] | null,"photo_version": number,"pinned_on": string | null,"price": number | null,"reviewed_at": string | null,"seasons": (Database["public"]['Enums']["season"])[],"size": string | null,"sold": boolean,"source_id": string | null,"status": Database["public"]['Enums']["garment_status"],"suggest": boolean,"uncertain_fields": (Database["public"]['Enums']["garment_field"])[],"updated_at": string,"user_id": string,"visibility": Database["public"]['Enums']["garment_visibility"],"warmth": number | null,"washed_at": string | null,"wear_count": number,"wears_since_wash": number
                  }
                  ComputedFields: never
                  Insert: {
                    "brand"?: string | null,"category"?: Database["public"]['Enums']["garment_category"] | null,"colors"?: (Database["public"]['Enums']["garment_color"])[],"count_from"?: string,"counted_since"?: string,"created_at"?: string,"currency"?: string | null,"extraction_status"?: Database["public"]['Enums']["extraction_status"],"fit"?: Database["public"]['Enums']["garment_fit"] | null,"formality"?: number | null,"id": string,"last_worn_at"?: string | null,"laundry_wear_id"?: string | null,"left_at"?: string | null,"lent_to"?: string | null,"material"?: Database["public"]['Enums']["garment_material"] | null,"notes"?: string | null,"occasions"?: (Database["public"]['Enums']["occasion"])[],"pattern"?: Database["public"]['Enums']["garment_pattern"] | null,"photo_version"?: number,"pinned_on"?: string | null,"price"?: number | null,"reviewed_at"?: string | null,"seasons"?: (Database["public"]['Enums']["season"])[],"size"?: string | null,"sold"?: boolean,"source_id"?: string | null,"status"?: Database["public"]['Enums']["garment_status"],"suggest"?: boolean,"uncertain_fields"?: (Database["public"]['Enums']["garment_field"])[],"updated_at"?: string,"user_id"?: string,"visibility"?: Database["public"]['Enums']["garment_visibility"],"warmth"?: number | null,"washed_at"?: string | null,"wear_count"?: number,"wears_since_wash"?: number
                  }
                  Update: {
                    "brand"?: string | null,"category"?: Database["public"]['Enums']["garment_category"] | null,"colors"?: (Database["public"]['Enums']["garment_color"])[],"count_from"?: string,"counted_since"?: string,"created_at"?: string,"currency"?: string | null,"extraction_status"?: Database["public"]['Enums']["extraction_status"],"fit"?: Database["public"]['Enums']["garment_fit"] | null,"formality"?: number | null,"id"?: string,"last_worn_at"?: string | null,"laundry_wear_id"?: string | null,"left_at"?: string | null,"lent_to"?: string | null,"material"?: Database["public"]['Enums']["garment_material"] | null,"notes"?: string | null,"occasions"?: (Database["public"]['Enums']["occasion"])[],"pattern"?: Database["public"]['Enums']["garment_pattern"] | null,"photo_version"?: number,"pinned_on"?: string | null,"price"?: number | null,"reviewed_at"?: string | null,"seasons"?: (Database["public"]['Enums']["season"])[],"size"?: string | null,"sold"?: boolean,"source_id"?: string | null,"status"?: Database["public"]['Enums']["garment_status"],"suggest"?: boolean,"uncertain_fields"?: (Database["public"]['Enums']["garment_field"])[],"updated_at"?: string,"user_id"?: string,"visibility"?: Database["public"]['Enums']["garment_visibility"],"warmth"?: number | null,"washed_at"?: string | null,"wear_count"?: number,"wears_since_wash"?: number
                  }
                  Relationships: [
                    
                  ]
                },"household_invites": {
                  Row: {
                    "code_hash": string,"created_at": string,"created_by": string,"expires_at": string,"household_id": string,"id": string,"used_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code_hash": string,"created_at"?: string,"created_by": string,"expires_at": string,"household_id": string,"id"?: string,"used_at"?: string | null
                  }
                  Update: {
                    "code_hash"?: string,"created_at"?: string,"created_by"?: string,"expires_at"?: string,"household_id"?: string,"id"?: string,"used_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "household_invites_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"household_join_attempts": {
                  Row: {
                    "attempted_at": string,"id": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempted_at"?: string,"id"?: never,"user_id": string
                  }
                  Update: {
                    "attempted_at"?: string,"id"?: never,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"household_members": {
                  Row: {
                    "display_name": string,"household_id": string,"joined_at": string,"role": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "display_name": string,"household_id": string,"joined_at"?: string,"role": string,"user_id": string
                  }
                  Update: {
                    "display_name"?: string,"household_id"?: string,"joined_at"?: string,"role"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "household_members_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"households": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"lucky_cache": {
                  Row: {
                    "cache_key": string,"created_at": string,"result": NonNullable<Json>,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cache_key": string,"created_at"?: string,"result": NonNullable<Json>,"user_id": string
                  }
                  Update: {
                    "cache_key"?: string,"created_at"?: string,"result"?: NonNullable<Json>,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"outfit_items": {
                  Row: {
                    "garment_id": string,"outfit_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "garment_id": string,"outfit_id": string
                  }
                  Update: {
                    "garment_id"?: string,"outfit_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "outfit_items_garment_id_fkey"
      columns: ["garment_id"]
isOneToOne: false
      referencedRelation: "garments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "outfit_items_outfit_id_fkey"
      columns: ["outfit_id"]
isOneToOne: false
      referencedRelation: "outfits"
      referencedColumns: ["id"]
    }
                  ]
                },"outfits": {
                  Row: {
                    "created_at": string,"id": string,"name": string | null,"occasion": Database["public"]['Enums']["occasion"] | null,"saved_at": string | null,"score": number | null,"source_id": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name"?: string | null,"occasion"?: Database["public"]['Enums']["occasion"] | null,"saved_at"?: string | null,"score"?: number | null,"source_id"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string | null,"occasion"?: Database["public"]['Enums']["occasion"] | null,"saved_at"?: string | null,"score"?: number | null,"source_id"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"planned_outfits": {
                  Row: {
                    "created_at": string,"garment_ids": (string)[],"id": string,"occasion": Database["public"]['Enums']["occasion"] | null,"planned_on": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"garment_ids": (string)[],"id"?: string,"occasion"?: Database["public"]['Enums']["occasion"] | null,"planned_on": string,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"garment_ids"?: (string)[],"id"?: string,"occasion"?: Database["public"]['Enums']["occasion"] | null,"planned_on"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"poll_options": {
                  Row: {
                    "poll_id": string,"position": number,"votes": number
                  }
                  ComputedFields: never
                  Insert: {
                    "poll_id": string,"position": number,"votes"?: number
                  }
                  Update: {
                    "poll_id"?: string,"position"?: number,"votes"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "poll_options_poll_id_fkey"
      columns: ["poll_id"]
isOneToOne: false
      referencedRelation: "polls"
      referencedColumns: ["id"]
    }
                  ]
                },"poll_salts": {
                  Row: {
                    "day": string,"salt": string
                  }
                  ComputedFields: never
                  Insert: {
                    "day": string,"salt"?: string
                  }
                  Update: {
                    "day"?: string,"salt"?: string
                  }
                  Relationships: [
                    
                  ]
                },"poll_votes": {
                  Row: {
                    "created_at": string,"ip_hash": string,"net_hash": string,"poll_id": string,"position": number,"voter_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"ip_hash": string,"net_hash": string,"poll_id": string,"position": number,"voter_id": string
                  }
                  Update: {
                    "created_at"?: string,"ip_hash"?: string,"net_hash"?: string,"poll_id"?: string,"position"?: number,"voter_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "poll_votes_poll_id_position_fkey"
      columns: ["poll_id","position"]
isOneToOne: false
      referencedRelation: "poll_options"
      referencedColumns: ["poll_id","position"]
    }
                  ]
                },"polls": {
                  Row: {
                    "closed_at": string | null,"created_at": string,"expires_at": string,"id": string,"option_count": number,"question": Database["public"]['Enums']["poll_question"],"token_hash": string,"user_id": string,"vote_salt": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "closed_at"?: string | null,"created_at"?: string,"expires_at": string,"id": string,"option_count": number,"question": Database["public"]['Enums']["poll_question"],"token_hash": string,"user_id": string,"vote_salt"?: string | null
                  }
                  Update: {
                    "closed_at"?: string | null,"created_at"?: string,"expires_at"?: string,"id"?: string,"option_count"?: number,"question"?: Database["public"]['Enums']["poll_question"],"token_hash"?: string,"user_id"?: string,"vote_salt"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "age_group": Database["public"]['Enums']["age_group"] | null,"body_type": Database["public"]['Enums']["body_type"] | null,"bottom_size": string | null,"chest_cm": number | null,"city_lat": number | null,"city_lon": number | null,"city_name": string | null,"clothing_type": Database["public"]['Enums']["clothing_type"] | null,"color_season": Database["public"]['Enums']["color_season"] | null,"created_at": string,"height_cm": number | null,"hips_cm": number | null,"language": Database["public"]['Enums']["app_language"] | null,"laundry_auto": boolean,"occasions": (Database["public"]['Enums']["occasion"])[],"onboarding_completed_at": string | null,"shoe_size": string | null,"styles": (Database["public"]['Enums']["style"])[],"timezone": string | null,"top_size": string | null,"updated_at": string,"user_id": string,"waist_cm": number | null,"wash_after_accessory": number | null,"wash_after_bag": number | null,"wash_after_bottom": number | null,"wash_after_headwear": number | null,"wash_after_one_piece": number | null,"wash_after_outerwear": number | null,"wash_after_shoes": number | null,"wash_after_top": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "age_group"?: Database["public"]['Enums']["age_group"] | null,"body_type"?: Database["public"]['Enums']["body_type"] | null,"bottom_size"?: string | null,"chest_cm"?: number | null,"city_lat"?: number | null,"city_lon"?: number | null,"city_name"?: string | null,"clothing_type"?: Database["public"]['Enums']["clothing_type"] | null,"color_season"?: Database["public"]['Enums']["color_season"] | null,"created_at"?: string,"height_cm"?: number | null,"hips_cm"?: number | null,"language"?: Database["public"]['Enums']["app_language"] | null,"laundry_auto"?: boolean,"occasions"?: (Database["public"]['Enums']["occasion"])[],"onboarding_completed_at"?: string | null,"shoe_size"?: string | null,"styles"?: (Database["public"]['Enums']["style"])[],"timezone"?: string | null,"top_size"?: string | null,"updated_at"?: string,"user_id": string,"waist_cm"?: number | null,"wash_after_accessory"?: number | null,"wash_after_bag"?: number | null,"wash_after_bottom"?: number | null,"wash_after_headwear"?: number | null,"wash_after_one_piece"?: number | null,"wash_after_outerwear"?: number | null,"wash_after_shoes"?: number | null,"wash_after_top"?: number | null
                  }
                  Update: {
                    "age_group"?: Database["public"]['Enums']["age_group"] | null,"body_type"?: Database["public"]['Enums']["body_type"] | null,"bottom_size"?: string | null,"chest_cm"?: number | null,"city_lat"?: number | null,"city_lon"?: number | null,"city_name"?: string | null,"clothing_type"?: Database["public"]['Enums']["clothing_type"] | null,"color_season"?: Database["public"]['Enums']["color_season"] | null,"created_at"?: string,"height_cm"?: number | null,"hips_cm"?: number | null,"language"?: Database["public"]['Enums']["app_language"] | null,"laundry_auto"?: boolean,"occasions"?: (Database["public"]['Enums']["occasion"])[],"onboarding_completed_at"?: string | null,"shoe_size"?: string | null,"styles"?: (Database["public"]['Enums']["style"])[],"timezone"?: string | null,"top_size"?: string | null,"updated_at"?: string,"user_id"?: string,"waist_cm"?: number | null,"wash_after_accessory"?: number | null,"wash_after_bag"?: number | null,"wash_after_bottom"?: number | null,"wash_after_headwear"?: number | null,"wash_after_one_piece"?: number | null,"wash_after_outerwear"?: number | null,"wash_after_shoes"?: number | null,"wash_after_top"?: number | null
                  }
                  Relationships: [
                    
                  ]
                },"push_claim_starts": {
                  Row: {
                    "id": number,"started_at": string,"token": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: never,"started_at"?: string,"token": string,"user_id": string
                  }
                  Update: {
                    "id"?: never,"started_at"?: string,"token"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"push_claims": {
                  Row: {
                    "attempts": number,"code_hash": string,"created_at": string,"expires_at": string,"nonce_hash": string,"token": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"code_hash": string,"created_at"?: string,"expires_at": string,"nonce_hash": string,"token": string,"user_id": string
                  }
                  Update: {
                    "attempts"?: number,"code_hash"?: string,"created_at"?: string,"expires_at"?: string,"nonce_hash"?: string,"token"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"push_tokens": {
                  Row: {
                    "device_secret_hash": string,"last_review_push_at": string | null,"platform": string,"review_ready": boolean,"token": string,"updated_at": string,"user_id": string,"weekly": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "device_secret_hash": string,"last_review_push_at"?: string | null,"platform": string,"review_ready"?: boolean,"token": string,"updated_at"?: string,"user_id"?: string,"weekly"?: boolean
                  }
                  Update: {
                    "device_secret_hash"?: string,"last_review_push_at"?: string | null,"platform"?: string,"review_ready"?: boolean,"token"?: string,"updated_at"?: string,"user_id"?: string,"weekly"?: boolean
                  }
                  Relationships: [
                    
                  ]
                },"quota_limits": {
                  Row: {
                    "daily_limit": number,"kind": Database["public"]['Enums']["quota_kind"]
                  }
                  ComputedFields: never
                  Insert: {
                    "daily_limit": number,"kind": Database["public"]['Enums']["quota_kind"]
                  }
                  Update: {
                    "daily_limit"?: number,"kind"?: Database["public"]['Enums']["quota_kind"]
                  }
                  Relationships: [
                    
                  ]
                },"rating_cache": {
                  Row: {
                    "cache_key": string,"created_at": string,"result": NonNullable<Json>,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cache_key": string,"created_at"?: string,"result": NonNullable<Json>,"user_id": string
                  }
                  Update: {
                    "cache_key"?: string,"created_at"?: string,"result"?: NonNullable<Json>,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"saved_trips": {
                  Row: {
                    "city": string,"created_at": string,"end_on": string,"id": string,"occasion": Database["public"]['Enums']["occasion"] | null,"result": NonNullable<Json>,"start_on": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city": string,"created_at"?: string,"end_on": string,"id"?: string,"occasion"?: Database["public"]['Enums']["occasion"] | null,"result": NonNullable<Json>,"start_on": string,"user_id"?: string
                  }
                  Update: {
                    "city"?: string,"created_at"?: string,"end_on"?: string,"id"?: string,"occasion"?: Database["public"]['Enums']["occasion"] | null,"result"?: NonNullable<Json>,"start_on"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"trip_cache": {
                  Row: {
                    "cache_key": string,"created_at": string,"result": NonNullable<Json>,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cache_key": string,"created_at"?: string,"result": NonNullable<Json>,"user_id": string
                  }
                  Update: {
                    "cache_key"?: string,"created_at"?: string,"result"?: NonNullable<Json>,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"usage_counters": {
                  Row: {
                    "count": number,"day": string,"kind": Database["public"]['Enums']["quota_kind"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "count"?: number,"day": string,"kind": Database["public"]['Enums']["quota_kind"],"user_id": string
                  }
                  Update: {
                    "count"?: number,"day"?: string,"kind"?: Database["public"]['Enums']["quota_kind"],"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"wears": {
                  Row: {
                    "created_at": string,"id": string,"occasion": Database["public"]['Enums']["occasion"] | null,"outfit_id": string,"photo_updated_at": string | null,"score": number | null,"user_id": string,"worn_on": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"occasion"?: Database["public"]['Enums']["occasion"] | null,"outfit_id": string,"photo_updated_at"?: string | null,"score"?: number | null,"user_id"?: string,"worn_on": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"occasion"?: Database["public"]['Enums']["occasion"] | null,"outfit_id"?: string,"photo_updated_at"?: string | null,"score"?: number | null,"user_id"?: string,"worn_on"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "wears_outfit_id_fkey"
      columns: ["outfit_id"]
isOneToOne: false
      referencedRelation: "outfits"
      referencedColumns: ["id"]
    }
                  ]
                },"weather_cache": {
                  Row: {
                    "hour": string,"location_key": string,"payload": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "hour": string,"location_key": string,"payload": NonNullable<Json>
                  }
                  Update: {
                    "hour"?: string,"location_key"?: string,"payload"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                },"wishlist_items": {
                  Row: {
                    "brand": string | null,"category": Database["public"]['Enums']["garment_category"],"checked_at": string,"colors": (Database["public"]['Enums']["garment_color"])[],"created_at": string,"currency": string | null,"duplicate_ids": (string)[],"fit": Database["public"]['Enums']["garment_fit"] | null,"formality": number | null,"id": string,"material": Database["public"]['Enums']["garment_material"] | null,"new_outfits": number,"note": string | null,"occasions": (Database["public"]['Enums']["occasion"])[],"pattern": Database["public"]['Enums']["garment_pattern"] | null,"price": number | null,"seasons": (Database["public"]['Enums']["season"])[],"updated_at": string,"user_id": string,"verdict": Database["public"]['Enums']["buy_verdict"],"warmth": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "brand"?: string | null,"category": Database["public"]['Enums']["garment_category"],"checked_at"?: string,"colors"?: (Database["public"]['Enums']["garment_color"])[],"created_at"?: string,"currency"?: string | null,"duplicate_ids"?: (string)[],"fit"?: Database["public"]['Enums']["garment_fit"] | null,"formality"?: number | null,"id"?: string,"material"?: Database["public"]['Enums']["garment_material"] | null,"new_outfits": number,"note"?: string | null,"occasions"?: (Database["public"]['Enums']["occasion"])[],"pattern"?: Database["public"]['Enums']["garment_pattern"] | null,"price"?: number | null,"seasons"?: (Database["public"]['Enums']["season"])[],"updated_at"?: string,"user_id"?: string,"verdict": Database["public"]['Enums']["buy_verdict"],"warmth"?: number | null
                  }
                  Update: {
                    "brand"?: string | null,"category"?: Database["public"]['Enums']["garment_category"],"checked_at"?: string,"colors"?: (Database["public"]['Enums']["garment_color"])[],"created_at"?: string,"currency"?: string | null,"duplicate_ids"?: (string)[],"fit"?: Database["public"]['Enums']["garment_fit"] | null,"formality"?: number | null,"id"?: string,"material"?: Database["public"]['Enums']["garment_material"] | null,"new_outfits"?: number,"note"?: string | null,"occasions"?: (Database["public"]['Enums']["occasion"])[],"pattern"?: Database["public"]['Enums']["garment_pattern"] | null,"price"?: number | null,"seasons"?: (Database["public"]['Enums']["season"])[],"updated_at"?: string,"user_id"?: string,"verdict"?: Database["public"]['Enums']["buy_verdict"],"warmth"?: number | null
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "can_read_photo":
{ Args: { "p_name": string }; Returns: boolean
                           },
"cast_poll_vote":
{ Args: { "p_ip_hash": string,"p_net_hash": string,"p_position": number,"p_token_hash": string,"p_voter_id": string }; Returns: string
                           },
"claim_review_push":
{ Args: { "p_user_id": string }; Returns: {
              "language": string,"ready": number,"token": string
            }[]
                           },
"consume_quota":
{ Args: { "p_day"?: string,"p_kind": Database["public"]['Enums']["quota_kind"],"p_user_id": string }; Returns: boolean
                           } |
{ Args: { "p_kind": Database["public"]['Enums']["quota_kind"],"p_limit": number,"p_user_id": string }; Returns: boolean
                           } |
{ Args: { "p_day": string,"p_kind": Database["public"]['Enums']["quota_kind"],"p_limit": number,"p_user_id": string }; Returns: boolean
                           },
"counts_since_wash":
{ Args: { "g": Omit<Database["public"]['Tables']["garments"]['Row'], Database["public"]['Tables']["garments"]['ComputedFields']>,"w": Omit<Database["public"]['Tables']["wears"]['Row'], Database["public"]['Tables']["wears"]['ComputedFields']> }; Returns: boolean
                           },
"create_household":
{ Args: { "p_display_name": string,"p_name": string }; Returns: string
                           },
"create_household_invite":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"create_poll":
{ Args: { "p_hours": number,"p_id": string,"p_option_count": number,"p_question": Database["public"]['Enums']["poll_question"],"p_token_hash": string,"p_user_id": string }; Returns: Json
                           },
"email_change_enabled":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"finish_push_claim":
{ Args: { "p_device_secret": string,"p_platform": string,"p_review_ready": boolean,"p_token": string,"p_user_id": string,"p_weekly": boolean }; Returns: boolean
                           },
"garment_slot":
{ Args: { "p_category": Database["public"]['Enums']["garment_category"] }; Returns: string
                           },
"household_depart":
{ Args: { "p_user_id": string }; Returns: boolean
                           },
"household_overview":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"household_peer":
{ Args: { "p_owner": string }; Returns: boolean
                           },
"household_peer_ids":
{ Args: Record<PropertyKey, never>; Returns: (string)[]
                           },
"join_household":
{ Args: { "p_code": string,"p_display_name": string }; Returns: string
                           },
"keep_alive":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"leave_household":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"lend_garment":
{ Args: { "p_garment_id": string }; Returns: string
                           },
"log_wear":
{ Args: { "p_garment_ids": (string)[],"p_occasion"?: Database["public"]['Enums']["occasion"],"p_score"?: number,"p_wear_id": string,"p_worn_on": string }; Returns: string
                           },
"min_app_version":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"plan_outfit":
{ Args: { "p_garment_ids": (string)[],"p_occasion"?: Database["public"]['Enums']["occasion"],"p_planned_on": string }; Returns: string
                           },
"planned_outfit_allowed":
{ Args: { "p_garment_ids": (string)[],"p_planned_on": string }; Returns: boolean
                           },
"poll_cleanup":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"poll_view":
{ Args: { "p_token_hash": string,"p_voter_id": string }; Returns: Json
                           },
"poll_vote_salts":
{ Args: { "p_token_hash": string }; Returns: Json
                           },
"polls_to_sweep":
{ Args: { "p_limit": number }; Returns: {
              "id": string,"option_count": number,"user_id": string
            }[]
                           },
"prune_expired_caches":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"public_app_config":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"push_claim_attempt":
{ Args: { "p_nonce_hash": string,"p_token": string,"p_user_id": string }; Returns: string
                           },
"quota_day":
{ Args: { "p_day": string }; Returns: string
                           },
"quota_status":
{ Args: { "p_local_day": string }; Returns: {
              "daily_limit": number,"kind": Database["public"]['Enums']["quota_kind"],"resets_at": string,"used": number
            }[]
                           },
"register_push_token":
{ Args: { "p_device_secret": string,"p_platform": string,"p_review_ready": boolean,"p_token": string,"p_weekly": boolean }; Returns: undefined
                           },
"release_household":
{ Args: { "p_user_id": string }; Returns: string
                           },
"remove_member":
{ Args: { "p_user_id": string }; Returns: string
                           },
"report_client_error":
{ Args: { "p_app_version"?: string,"p_message": string,"p_platform"?: string,"p_route"?: string,"p_stack"?: string,"p_update_id"?: string }; Returns: undefined
                           },
"request_weekly_summary":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"return_garment":
{ Args: { "p_garment_id": string }; Returns: string
                           },
"save_outfit":
{ Args: { "p_garment_ids": (string)[],"p_name"?: string,"p_occasion"?: Database["public"]['Enums']["occasion"],"p_score"?: number }; Returns: string
                           },
"start_push_claim":
{ Args: { "p_code_hash": string,"p_nonce_hash": string,"p_token": string,"p_user_id": string }; Returns: boolean
                           },
"update_saved_outfit":
{ Args: { "p_garment_ids": (string)[],"p_name"?: string,"p_occasion"?: Database["public"]['Enums']["occasion"],"p_outfit_id": string,"p_score"?: number }; Returns: string
                           },
"user_day":
{ Args: { "p_at": string,"p_user_id": string }; Returns: string
                           },
"wears_before_wash":
{ Args: { "p_category": Database["public"]['Enums']["garment_category"],"p_user_id": string }; Returns: number
                           },
"weekly_summary_targets":
{ Args: Record<PropertyKey, never>; Returns: {
              "language": string,"outfits": number,"token": string,"unused": number,"user_id": string
            }[]
                           }
          }
          Enums: {
            "age_group": "under_18"|"18_24"|"25_34"|"35_44"|"45_54"|"55_plus","app_language": "en"|"es","body_type": "hourglass"|"pear"|"apple"|"rectangle"|"inverted_triangle"|"trapezoid"|"triangle"|"oval","buy_verdict": "buy"|"think"|"skip","challenge_kind": "log_days"|"rewear_forgotten"|"distinct_outfits"|"every_shoe"|"top_rated_again"|"let_go"|"color_variety"|"closet_share","clothing_type": "feminine"|"masculine"|"everything","color_season": "light_spring"|"warm_spring"|"bright_spring"|"light_summer"|"cool_summer"|"soft_summer"|"soft_autumn"|"warm_autumn"|"deep_autumn"|"deep_winter"|"cool_winter"|"bright_winter","extraction_status": "pending"|"done"|"failed"|"over_quota","garment_category": "t_shirt"|"blouse"|"shirt"|"polo"|"tank_top"|"sweater"|"hoodie"|"cardigan"|"pants"|"jeans"|"shorts"|"skirt"|"leggings"|"dress"|"jumpsuit"|"jacket"|"blazer"|"coat"|"vest"|"sneakers"|"shoes"|"heels"|"flats"|"sandals"|"boots"|"loafers"|"bag"|"hat"|"belt"|"scarf"|"tie"|"jewelry"|"sunglasses"|"watch"|"accessory","garment_color": "black"|"white"|"gray"|"navy"|"blue"|"light_blue"|"red"|"burgundy"|"pink"|"purple"|"green"|"olive"|"yellow"|"orange"|"brown"|"camel"|"beige"|"cream"|"gold"|"silver","garment_field": "category"|"colors"|"pattern"|"material"|"formality"|"seasons"|"warmth"|"fit"|"occasions","garment_fit": "fitted"|"regular"|"loose"|"oversized","garment_material": "cotton"|"denim"|"wool"|"knit"|"leather"|"synthetic"|"silk"|"linen"|"other","garment_pattern": "solid"|"striped"|"checked"|"floral"|"polka_dot"|"animal_print"|"geometric"|"graphic"|"other","garment_status": "available"|"laundry"|"lent"|"donated","garment_visibility": "private"|"household","occasion": "office"|"university"|"going_out"|"home"|"event"|"sport","poll_question": "which_one"|"today"|"tonight"|"work"|"event","quota_kind": "extraction"|"rating"|"lucky"|"for_you"|"trip"|"buy_check"|"stylist"|"link_import"|"resale_draft"|"detection"|"poll","season": "spring"|"summer"|"autumn"|"winter","style": "casual"|"elegant"|"minimalist"|"sporty"|"urban"|"bohemian"|"classic"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "age_group": ["under_18", "18_24", "25_34", "35_44", "45_54", "55_plus"],"app_language": ["en", "es"],"body_type": ["hourglass", "pear", "apple", "rectangle", "inverted_triangle", "trapezoid", "triangle", "oval"],"buy_verdict": ["buy", "think", "skip"],"challenge_kind": ["log_days", "rewear_forgotten", "distinct_outfits", "every_shoe", "top_rated_again", "let_go", "color_variety", "closet_share"],"clothing_type": ["feminine", "masculine", "everything"],"color_season": ["light_spring", "warm_spring", "bright_spring", "light_summer", "cool_summer", "soft_summer", "soft_autumn", "warm_autumn", "deep_autumn", "deep_winter", "cool_winter", "bright_winter"],"extraction_status": ["pending", "done", "failed", "over_quota"],"garment_category": ["t_shirt", "blouse", "shirt", "polo", "tank_top", "sweater", "hoodie", "cardigan", "pants", "jeans", "shorts", "skirt", "leggings", "dress", "jumpsuit", "jacket", "blazer", "coat", "vest", "sneakers", "shoes", "heels", "flats", "sandals", "boots", "loafers", "bag", "hat", "belt", "scarf", "tie", "jewelry", "sunglasses", "watch", "accessory"],"garment_color": ["black", "white", "gray", "navy", "blue", "light_blue", "red", "burgundy", "pink", "purple", "green", "olive", "yellow", "orange", "brown", "camel", "beige", "cream", "gold", "silver"],"garment_field": ["category", "colors", "pattern", "material", "formality", "seasons", "warmth", "fit", "occasions"],"garment_fit": ["fitted", "regular", "loose", "oversized"],"garment_material": ["cotton", "denim", "wool", "knit", "leather", "synthetic", "silk", "linen", "other"],"garment_pattern": ["solid", "striped", "checked", "floral", "polka_dot", "animal_print", "geometric", "graphic", "other"],"garment_status": ["available", "laundry", "lent", "donated"],"garment_visibility": ["private", "household"],"occasion": ["office", "university", "going_out", "home", "event", "sport"],"poll_question": ["which_one", "today", "tonight", "work", "event"],"quota_kind": ["extraction", "rating", "lucky", "for_you", "trip", "buy_check", "stylist", "link_import", "resale_draft", "detection", "poll"],"season": ["spring", "summer", "autumn", "winter"],"style": ["casual", "elegant", "minimalist", "sporty", "urban", "bohemian", "classic"]
          }
        }
} as const
