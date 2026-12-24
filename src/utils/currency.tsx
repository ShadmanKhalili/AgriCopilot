import React from 'react';
import { useAppSettings } from '../context/AppSettingsContext';
import { toBn } from './banglaNum';

export interface AgriCurrencyProps {
  amount: number | string;
  unit?: string;
  className?: string;
  amountClassName?: string;
  unitClassName?: string;
  symbol?: string;
}

/**
 * Standardized Agricultural Currency & Unit Typographic Rhythm
 * Strict glyph tight-binding ৳1,150 with muted secondary unit subscript (/মণ, /কেজি)
 * Completely prevents awkward line wrapping on mobile viewport widths.
 * In Bangla the digits are Bangla, and "BDT" is left out (৳ says it).
 */
export const AgriCurrency: React.FC<AgriCurrencyProps> = ({
  amount,
  unit,
  className = '',
  amountClassName = '',
  unitClassName = '',
  symbol = '৳',
}) => {
  const bn = useAppSettings().lang === 'bn';
  const grouped = isNaN(Number(amount)) ? String(amount) : Number(amount).toLocaleString(bn ? 'en-IN' : 'en-US');
  const formattedAmount = bn ? toBn(grouped) : grouped;
  const shownUnit = bn && unit === 'BDT' ? undefined : unit;

  return (
    <span
      className={`inline-flex items-baseline whitespace-nowrap tabular-nums font-mono ${className}`}
    >
      <span className={`font-bold tracking-tight ${amountClassName}`}>
        {symbol}
        {formattedAmount}
      </span>
      {shownUnit && (
        <span
          className={`text-[length:max(0.75em,11px)] font-sans font-normal opacity-70 ml-0.5 select-none ${unitClassName}`}
        >
          {shownUnit.startsWith('/') ? shownUnit : `/${shownUnit}`}
        </span>
      )}
    </span>
  );
};

export default AgriCurrency;
