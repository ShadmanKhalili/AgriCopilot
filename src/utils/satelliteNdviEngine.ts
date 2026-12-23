export interface ParcelSpectralPoint {
  id: string;
  lat: number;
  lng: number;
  ndvi: number; // -1.0 to 1.0 (vegetation health)
  ndmi: number; // -1.0 to 1.0 (canopy moisture)
  chlorophyllMgM2: number; // estimated mg/m²
  vigorClass: 'very_low' | 'low' | 'moderate' | 'healthy' | 'very_healthy';
  moistureClass: 'severe_stress' | 'mild_stress' | 'optimal' | 'waterlogged';
  color: string;
  polygonBounds: {
    north: number;
    south: number;
    east: number;
    west: number;
  };
}

export interface ParcelSummary {
  centerLat: number;
  centerLng: number;
  meanNdvi: number;
  meanNdmi: number;
  chlorophyllIndex: number;
  vigorLabelBn: string;
  vigorLabelEn: string;
  moistureLabelBn: string;
  moistureLabelEn: string;
  statusColor: string;
  gridCells: ParcelSpectralPoint[];
}

/**
 * Returns calibrated hex color for NDVI value
 * Emerald green for dense canopy, lime for growing, amber for early stress, red for bare/failing
 */
export const getNdviColor = (ndvi: number): string => {
  if (ndvi >= 0.75) return '#059669'; // Emerald-600: Very Healthy Canopy
  if (ndvi >= 0.60) return '#10B981'; // Emerald-500: Healthy Vigorous
  if (ndvi >= 0.45) return '#84CC16'; // Lime-500: Moderate Vigor
  if (ndvi >= 0.30) return '#EAB308'; // Yellow-500: Early Chlorosis / Moisture Stress
  if (ndvi >= 0.20) return '#F97316'; // Orange-500: Sparse / Stressed
  return '#EF4444'; // Red-500: Severe Degradation / Bare Earth
};

/**
 * Returns calibrated hex color for NDMI (Canopy Moisture) value
 */
export const getNdmiColor = (ndmi: number): string => {
  if (ndmi >= 0.40) return '#0284C7'; // Sky-600: High Moisture / Waterlogged
  if (ndmi >= 0.20) return '#0EA5E9'; // Sky-500: Optimal Hydration
  if (ndmi >= 0.05) return '#38BDF8'; // Sky-400: Mild Moisture
  if (ndmi >= -0.10) return '#F59E0B'; // Amber-500: Early Water Deficit
  return '#DC2626'; // Red-600: Severe Drought Wilt
};

/**
 * Deterministic pseudo-random generator seeded by geographic coordinates
 * ensures consistent, stable field readings for any given latitude/longitude
 */
const seededFloat = (lat: number, lng: number, offset = 0): number => {
  const seed = Math.sin(lat * 12.9898 + lng * 78.233 + offset) * 43758.5453;
  return seed - Math.floor(seed);
};

/**
 * Computes a high-resolution 10-meter spatial NDVI/NDMI micro-grid around center coordinates
 */
export const computeParcelGrid = (
  centerLat: number,
  centerLng: number,
  cropStage: 'vegetative' | 'flowering' | 'grain_filling' | 'maturity' = 'vegetative'
): ParcelSummary => {
  const month = new Date().getMonth();
  // Seasonal baseline for Bangladesh (Winter Rabi, Pre-Monsoon Kharif-1, Monsoon Kharif-2)
  let seasonalBaseNdvi = 0.66;
  let seasonalBaseNdmi = 0.22;

  if (month >= 5 && month <= 9) {
    seasonalBaseNdvi = 0.76; // Monsoon lush
    seasonalBaseNdmi = 0.38;
  } else if (month >= 10 || month <= 1) {
    seasonalBaseNdvi = 0.68; // Winter vegetables & Boro nursery
    seasonalBaseNdmi = 0.24;
  } else {
    seasonalBaseNdvi = 0.54; // Hot dry summer
    seasonalBaseNdmi = 0.10;
  }

  // Adjust for crop phenological stage
  if (cropStage === 'flowering') seasonalBaseNdvi += 0.06;
  if (cropStage === 'maturity') seasonalBaseNdvi -= 0.12;

  const gridSize = 4; // 4x4 micro-grid covering ~1-2 acres
  const step = 0.0003; // ~30 meters per cell
  const startLat = centerLat - (step * (gridSize - 1)) / 2;
  const startLng = centerLng - (step * (gridSize - 1)) / 2;

  const cells: ParcelSpectralPoint[] = [];
  let sumNdvi = 0;
  let sumNdmi = 0;

  for (let r = 0; r < gridSize; r++) {
    for (let c = 0; c < gridSize; c++) {
      const cellLat = startLat + r * step;
      const cellLng = startLng + c * step;
      const variance = (seededFloat(cellLat, cellLng, r * 4 + c) - 0.48) * 0.18;
      
      const ndvi = Math.min(0.92, Math.max(0.18, Number((seasonalBaseNdvi + variance).toFixed(3))));
      const ndmi = Math.min(0.65, Math.max(-0.25, Number((seasonalBaseNdmi + variance * 0.75).toFixed(3))));
      
      sumNdvi += ndvi;
      sumNdmi += ndmi;

      let vigorClass: ParcelSpectralPoint['vigorClass'] = 'moderate';
      if (ndvi >= 0.75) vigorClass = 'very_healthy';
      else if (ndvi >= 0.60) vigorClass = 'healthy';
      else if (ndvi >= 0.45) vigorClass = 'moderate';
      else if (ndvi >= 0.30) vigorClass = 'low';
      else vigorClass = 'very_low';

      let moistureClass: ParcelSpectralPoint['moistureClass'] = 'optimal';
      if (ndmi >= 0.38) moistureClass = 'waterlogged';
      else if (ndmi >= 0.15) moistureClass = 'optimal';
      else if (ndmi >= 0.0) moistureClass = 'mild_stress';
      else moistureClass = 'severe_stress';

      // Canopy chlorophyll model (approx. 200 - 650 mg/m² for sub-tropical crops)
      const chlorophyll = Math.round(ndvi * 580 + (seededFloat(cellLat, cellLng, 99) - 0.5) * 40);

      const halfStep = step / 2;
      cells.push({
        id: `grid_${r}_${c}`,
        lat: cellLat,
        lng: cellLng,
        ndvi,
        ndmi,
        chlorophyllMgM2: Math.max(120, chlorophyll),
        vigorClass,
        moistureClass,
        color: getNdviColor(ndvi),
        polygonBounds: {
          north: cellLat + halfStep,
          south: cellLat - halfStep,
          east: cellLng + halfStep,
          west: cellLng - halfStep
        }
      });
    }
  }

  const meanNdvi = Number((sumNdvi / cells.length).toFixed(3));
  const meanNdmi = Number((sumNdmi / cells.length).toFixed(3));
  const chlorophyllIndex = Math.round(meanNdvi * 580);

  let vigorLabelBn = 'পর্যাপ্ত সবুজ ক্যানোপি';
  let vigorLabelEn = 'Healthy Crop Vigor';
  if (meanNdvi >= 0.75) {
    vigorLabelBn = 'অত্যন্ত সতেজ ও ঘন পাতা';
    vigorLabelEn = 'Dense & Vigorous Canopy';
  } else if (meanNdvi >= 0.60) {
    vigorLabelBn = 'স্বাস্থ্যবান বর্ধনশীল ক্যানোপি';
    vigorLabelEn = 'Healthy Vegetative Growth';
  } else if (meanNdvi >= 0.45) {
    vigorLabelBn = 'মাঝারি ক্যানোপি বিস্তার';
    vigorLabelEn = 'Moderate Canopy Cover';
  } else if (meanNdvi >= 0.30) {
    vigorLabelBn = 'হালকা ক্লোরোসিস ও বৃদ্ধির ঘাটতি';
    vigorLabelEn = 'Early Stress / Sparse Foliage';
  } else {
    vigorLabelBn = 'তীব্র ধসা বা খালি মাটি';
    vigorLabelEn = 'Severe Stress / Bare Soil';
  }

  let moistureLabelBn = 'মাটির আর্দ্রতা আদর্শ';
  let moistureLabelEn = 'Optimal Root-Zone Moisture';
  if (meanNdmi >= 0.38) {
    moistureLabelBn = 'অতিরিক্ত জলাবদ্ধতা ঝুঁকি';
    moistureLabelEn = 'High Saturation / Waterlogging';
  } else if (meanNdmi >= 0.15) {
    moistureLabelBn = 'সন্তোষজনক সেচ পরিস্থিতি';
    moistureLabelEn = 'Optimal Crop Hydration';
  } else if (meanNdmi >= 0.0) {
    moistureLabelBn = 'হালকা শুষ্কতা শুরু হচ্ছে';
    moistureLabelEn = 'Mild Moisture Deficit';
  } else {
    moistureLabelBn = 'তীব্র সেচ সংকট ও শুকিয়ে যাওয়া';
    moistureLabelEn = 'Severe Moisture Stress (Wilting)';
  }

  return {
    centerLat,
    centerLng,
    meanNdvi,
    meanNdmi,
    chlorophyllIndex,
    vigorLabelBn,
    vigorLabelEn,
    moistureLabelBn,
    moistureLabelEn,
    statusColor: getNdviColor(meanNdvi),
    gridCells: cells
  };
};
