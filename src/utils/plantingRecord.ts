/**
 * The record saved when a farmer chooses a crop from the planting advice, and
 * again when it is in the ground. It must hold every field `isValidPlantingIntent`
 * in firestore.rules asks for, or the database refuses it. Pure.
 */
export interface PlantingAnswers {
  landType: string;
  landSize: string;
  irrigation: string;
  previousCrop: string;
  budget: string;
  targetTime: string;
}

/** The rules refuse an empty answer. */
const text = (value: unknown): string => (typeof value === 'string' && value.trim() ? value.trim().slice(0, 128) : 'not given');

export const plantingRecord = (input: {
  uid: string;
  crop: string;
  place: { latitude: number; longitude: number };
  answers: PlantingAnswers;
  recommended?: unknown[];
  stage: 'farmer_selected' | 'confirmed_planting';
  status: 'intent_registered' | 'field_planted';
  now?: Date;
}) => ({
  userId: input.uid,
  pipelineStage: input.stage,
  status: input.status,
  recommendedCrop: text(input.crop),
  recommendedCrops: (input.recommended ?? []).filter((c): c is string => typeof c === 'string' && !!c).slice(0, 10).map((c) => c.slice(0, 100)),
  latitude: input.place.latitude,
  longitude: input.place.longitude,
  landType: text(input.answers.landType),
  landSize: text(input.answers.landSize),
  irrigation: text(input.answers.irrigation),
  previousCrop: text(input.answers.previousCrop),
  budget: text(input.answers.budget),
  targetTime: text(input.answers.targetTime),
  createdAt: (input.now ?? new Date()).toISOString(),
});
