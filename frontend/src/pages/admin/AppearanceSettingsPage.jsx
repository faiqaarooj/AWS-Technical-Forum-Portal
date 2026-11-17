import React from 'react';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import { Card, CardHeader } from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import {
  Palette,
  CheckCircle2,
  ShieldCheck,
  Layers,
  Sparkles,
} from 'lucide-react';

export const AppearanceSettingsPage = () => {
  const paletteTokens = [
    { name: 'Main Page Background', hex: '#F7FAF8', desc: 'Slightly off-white neutral canvas for all portals' },
    { name: 'Cards & Panels', hex: '#FFFFFF', desc: 'Pure white surfaces for cards, tables, and modals' },
    { name: 'Primary Green', hex: '#2F8052', desc: 'Primary buttons, active indicators, and key actions' },
    { name: 'Light Green Background', hex: '#E2F2E8', desc: 'Selected items, pill tags, and soft info panels' },
    { name: 'Hover Green', hex: '#276B45', desc: 'State feedback for primary green interactives' },
    { name: 'Main Text', hex: '#172B24', desc: 'Deep charcoal primary typography with high contrast' },
    { name: 'Secondary Text', hex: '#64756B', desc: 'Sage neutral typography for metadata and captions' },
    { name: 'Borders & Dividers', hex: '#E5EBE7', desc: 'Subtle boundary dividers and card outlines' },
    { name: 'Disabled Elements', hex: '#A7B2AA', desc: 'Muted text and inactive state controls' },
  ];

  return (
    <div className="flex-1 flex flex-col min-h-screen bg-[#F7FAF8]">
      <TopBar
        title="Appearance Settings"
        subtitle="Global Visual Identity & Theme Standards"
      />

      <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-5xl mx-auto w-full">
        {/* Status Notification Banner */}
        <div className="p-5 rounded-2xl border border-[#E5EBE7] bg-white flex items-start sm:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#E2F2E8] border border-[#E5EBE7] flex items-center justify-center text-[#2F8052] shrink-0">
              <Palette className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-[#172B24]">
                  Active Global Appearance
                </h2>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-[#E2F2E8] text-[#2F8052] border border-[#2F8052]/30 flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" />
                  White & Light Green
                </span>
              </div>
              <p className="text-xs text-[#64756B] mt-1">
                The community hub is permanently consolidated to a unified White and Light Green theme across all administrative and student portals.
              </p>
            </div>
          </div>
        </div>

        {/* 1. Global Visual Theme Overview */}
        <Card>
          <CardHeader
            title="Design System Palette Tokens"
            subtitle="Standardized color tokens applied consistently across all cards, modals, tables, and navigation elements."
            icon={Palette}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
            {paletteTokens.map((token) => (
              <div
                key={token.name}
                className="p-4 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-[#172B24]">{token.name}</span>
                    <span className="text-[11px] font-mono text-[#64756B]">{token.hex}</span>
                  </div>
                  <p className="text-[11px] text-[#64756B] leading-relaxed mb-3">
                    {token.desc}
                  </p>
                </div>
                <div
                  className="h-8 rounded-lg border border-[#E5EBE7] shadow-2xs"
                  style={{ backgroundColor: token.hex }}
                />
              </div>
            ))}
          </div>

          <div className="mt-6 pt-4 border-t border-[#E5EBE7] flex items-center gap-2 text-xs text-[#64756B]">
            <ShieldCheck className="w-4 h-4 text-[#2F8052] shrink-0" />
            <span>Theme switching has been consolidated into this single, permanent production theme.</span>
          </div>
        </Card>

        {/* 2. Component Design Standards Live Preview */}
        <Card>
          <CardHeader
            title="Theme Preview & UI Standards"
            subtitle="Live representation of primary controls, badges, and layout panels under the active theme."
            icon={Sparkles}
          />

          <div className="space-y-6 pt-2">
            {/* Buttons & Actions */}
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#64756B] mb-3">
                Action Controls
              </h4>
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="primary" size="sm">Primary Action</Button>
                <Button variant="secondary" size="sm">Secondary Action</Button>
                <Button variant="outline" size="sm">Outline Button</Button>
                <Button variant="danger" size="sm">Destructive Action</Button>
                <Button variant="ghost" size="sm">Ghost Action</Button>
              </div>
            </div>

            {/* Semantic Status Badges */}
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#64756B] mb-3">
                Semantic Status Indicators
              </h4>
              <div className="flex flex-wrap items-center gap-2.5">
                <Badge variant="success">Completed / Approved</Badge>
                <Badge variant="warning">Under Review / Pending</Badge>
                <Badge variant="danger">Changes Requested / Rejected</Badge>
                <Badge variant="info">Informational State</Badge>
                <Badge variant="default">Neutral / Inactive</Badge>
              </div>
            </div>

            {/* Interactive Panel Sample */}
            <div className="p-4 rounded-xl border border-[#E5EBE7] bg-[#E2F2E8] flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Layers className="w-5 h-5 text-[#2F8052]" />
                <div>
                  <h5 className="text-xs font-bold text-[#172B24]">Active Section Panel</h5>
                  <p className="text-[11px] text-[#64756B]">Selected navigation items and highlighted informational cards</p>
                </div>
              </div>
              <span className="text-xs font-bold text-[#2F8052]">#E2F2E8</span>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};

export default AppearanceSettingsPage;
