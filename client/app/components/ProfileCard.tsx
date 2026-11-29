"use client";

import { useRecoilState } from "recoil";
import { PROFILE_FIELDS, profileState } from "../state";
import { Card, Field, inputClass } from "./ui";
import { displayNumber, parseNumber } from "./inputs";

export default function ProfileCard() {
  const [profile, setProfile] = useRecoilState(profileState);
  return (
    <Card title="Lifter profile" subtitle="Baseline the model scales every prescription against">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {PROFILE_FIELDS.map(({ key, label, unit, step, min, max }) => (
          <Field key={key} label={label} unit={unit}>
            <input
              type="number"
              inputMode="decimal"
              step={step}
              min={min}
              max={max}
              value={displayNumber(profile[key])}
              onChange={(e) => setProfile({ ...profile, [key]: parseNumber(e.target.value) })}
              className={inputClass}
            />
          </Field>
        ))}
        <Field label="Sex">
          <select
            value={profile.sex_binary}
            onChange={(e) => setProfile({ ...profile, sex_binary: Number(e.target.value) === 1 ? 1 : 0 })}
            className={inputClass}
          >
            <option value={1}>Male</option>
            <option value={0}>Female</option>
          </select>
        </Field>
      </div>
    </Card>
  );
}
