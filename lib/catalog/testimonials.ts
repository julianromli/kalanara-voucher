import type { Testimonial, TestimonialInsert, TestimonialUpdate } from "@/lib/database.types";

/** `initials` is deprecated: it is derived from the name when shown. */
export const TESTIMONIAL_SELECT =
  "id, for_text, quote, name, location, sort_order, is_active, created_at, updated_at";

export type TestimonialRecord = Omit<Testimonial, "initials">;
export type TestimonialCreateInput = Omit<TestimonialInsert, "initials">;
export type TestimonialUpdateInput = Omit<TestimonialUpdate, "initials">;
