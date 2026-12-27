import React from 'react';
import { Store, X } from 'lucide-react';
import { ShopDefinition, ShopItem } from '../game/types';

interface ShopModalProps {
  shop: ShopDefinition;
  money: number;
  onBuy: (item: ShopItem) => void;
  onClose: () => void;
}

export const ShopModal: React.FC<ShopModalProps> = ({ shop, money, onBuy, onClose }) => {
  return (
    <div className="pointer-events-auto fixed inset-0 z-40 bg-black/55 flex items-center justify-center p-4">
      <div className="bg-[#0e151d] border border-white/12 rounded-xl w-full max-w-md text-slate-100 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Store className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="font-display text-base font-bold leading-tight">{shop.name}</h2>
              <p className="text-xs text-slate-400">{shop.malayalamSubtitle}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-2.5">
          <div className="flex justify-between text-xs text-slate-400 mb-1">
            <span>Available Items & Services</span>
            <span className="font-mono text-amber-400 font-semibold">Balance: ₹{money.toLocaleString('en-IN')}</span>
          </div>

          {shop.items.map((item) => {
            const canAfford = money >= item.price;
            return (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 bg-white/5 border border-white/10 rounded-lg p-3"
              >
                <div>
                  <div className="text-sm font-semibold text-white">{item.name}</div>
                  <div className="text-xs text-slate-400">{item.description}</div>
                </div>
                <button
                  onClick={() => onBuy(item)}
                  disabled={!canAfford}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                    canAfford
                      ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                      : 'bg-white/10 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  ₹{item.price}
                </button>
              </div>
            );
          })}
        </div>

        <div className="px-5 py-3 border-t border-white/10 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium cursor-pointer"
          >
            Close Counter
          </button>
        </div>
      </div>
    </div>
  );
};
