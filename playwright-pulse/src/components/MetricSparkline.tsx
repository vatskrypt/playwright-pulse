import React from 'react';

interface MetricSparklineProps {
  values: number[]; // In chronological order (oldest to newest)
  threshold?: number;
  width?: number;
  height?: number;
  unit?: string;
  className?: string;
}

export const MetricSparkline: React.FC<MetricSparklineProps> = ({
  values,
  threshold,
  width = 64,
  height = 20,
  unit = 'ms',
  className = '',
}) => {
  if (!values || values.length === 0) {
    return null;
  }

  // If only 1 point, render a single centered dot
  if (values.length === 1) {
    const val = values[0];
    const isGood = threshold !== undefined ? val <= threshold : true;
    return (
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className={`overflow-visible ${className}`}
        aria-hidden="true"
      >
        <circle
          cx={width / 2}
          cy={height / 2}
          r={2.5}
          className={isGood ? 'fill-emerald-500' : 'fill-rose-500'}
        />
      </svg>
    );
  }

  const padX = 3;
  const padY = 3;

  const allVals = threshold !== undefined ? [...values, threshold] : values;
  const minVal = Math.min(...allVals);
  const maxVal = Math.max(...allVals);
  const range = maxVal - minVal || 1;

  const getX = (idx: number) => padX + (idx / (values.length - 1)) * (width - padX * 2);
  const getY = (val: number) => padY + ((maxVal - val) / range) * (height - padY * 2);

  const points = values.map((v, i) => `${getX(i).toFixed(1)},${getY(v).toFixed(1)}`).join(' ');
  const latestVal = values[values.length - 1];
  const latestX = getX(values.length - 1);
  const latestY = getY(latestVal);
  const isLatestGood = threshold !== undefined ? latestVal <= threshold : true;

  const thresholdY = threshold !== undefined ? getY(threshold) : null;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={`overflow-visible shrink-0 ${className}`}
      aria-hidden="true"
    >
      {thresholdY !== null && (
        <line
          x1={padX}
          x2={width - padX}
          y1={thresholdY}
          y2={thresholdY}
          strokeDasharray="2 2"
          className="stroke-slate-300 dark:stroke-slate-600"
          strokeWidth="0.75"
        />
      )}
      <polyline
        points={points}
        fill="none"
        className="stroke-indigo-500 dark:stroke-indigo-400"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {values.map((v, i) => (
        <circle
          key={i}
          cx={getX(i)}
          cy={getY(v)}
          r={i === values.length - 1 ? 2.5 : 1.5}
          className={
            i === values.length - 1
              ? isLatestGood
                ? 'fill-emerald-500'
                : 'fill-rose-500'
              : 'fill-indigo-400 dark:fill-indigo-300'
          }
        />
      ))}
    </svg>
  );
};
