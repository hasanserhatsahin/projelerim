import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text,
  TextInput, TextInputProps, View, ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export const C = {
  bg: '#F3F5F9',
  card: '#FFFFFF',
  text: '#16202E',
  sub: '#647084',
  border: '#DDE2EA',
  primary: '#1F5EDB',
  primarySoft: '#E6EEFD',
  green: '#16884A',
  greenSoft: '#E3F5EA',
  red: '#C8322F',
  redSoft: '#FBE7E6',
  amber: '#B76E00',
  amberSoft: '#FFF2DC',
};

export function Screen({ children, scroll = true, footer }: { children: React.ReactNode; scroll?: boolean; footer?: React.ReactNode }) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['bottom', 'left', 'right']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
        {scroll ? (
          <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        ) : (
          <View style={{ flex: 1 }}>{children}</View>
        )}
        {footer ? <View style={s.footer}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Card({ children, style, title, right }: { children?: React.ReactNode; style?: ViewStyle; title?: string; right?: React.ReactNode }) {
  return (
    <View style={[s.card, style]}>
      {title ? (
        <View style={[s.row, { marginBottom: 10 }]}>
          <Text style={s.cardTitle}>{title}</Text>
          {right}
        </View>
      ) : null}
      {children}
    </View>
  );
}

type BtnVariant = 'primary' | 'secondary' | 'danger' | 'success' | 'ghost';
export function Btn({ title, onPress, variant = 'primary', disabled, loading, style, small }: {
  title: string; onPress: () => void; variant?: BtnVariant; disabled?: boolean; loading?: boolean; style?: ViewStyle; small?: boolean;
}) {
  const bg = { primary: C.primary, secondary: C.primarySoft, danger: C.red, success: C.green, ghost: 'transparent' }[variant];
  const fg = variant === 'secondary' || variant === 'ghost' ? C.primary : '#fff';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        s.btn,
        small && { paddingVertical: 8, paddingHorizontal: 12 },
        { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 },
        variant === 'ghost' && { borderWidth: 1, borderColor: C.border },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[s.btnText, { color: fg }, small && { fontSize: 14 }]}>{title}</Text>}
    </Pressable>
  );
}

export function Field({ label, style, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ marginBottom: 10, flex: (style as ViewStyle)?.flex }}>
      <Text style={s.label}>{label}</Text>
      <TextInput placeholderTextColor="#9AA3B2" style={[s.input, props.multiline && { minHeight: 70, textAlignVertical: 'top' }]} {...props} />
    </View>
  );
}

export function Row({ children, style, gap = 10 }: { children: React.ReactNode; style?: ViewStyle; gap?: number }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;
}

export function KV({ k, v, bold, color }: { k: string; v: string; bold?: boolean; color?: string }) {
  return (
    <View style={[s.row, { paddingVertical: 4 }]}>
      <Text style={[s.sub, bold && { color: C.text, fontWeight: '700' }]}>{k}</Text>
      <Text style={[s.text, bold && { fontWeight: '800', fontSize: 17 }, color ? { color } : null]}>{v}</Text>
    </View>
  );
}

export function Badge({ text, tone = 'blue' }: { text: string; tone?: 'blue' | 'green' | 'red' | 'amber' | 'gray' }) {
  const map = {
    blue: [C.primarySoft, C.primary], green: [C.greenSoft, C.green], red: [C.redSoft, C.red],
    amber: [C.amberSoft, C.amber], gray: ['#ECEFF3', C.sub],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View style={{ backgroundColor: bg, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, alignSelf: 'flex-start' }}>
      <Text style={{ color: fg, fontSize: 12, fontWeight: '700' }}>{text}</Text>
    </View>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { key: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <View style={s.seg}>
      {options.map((o) => (
        <Pressable key={o.key} onPress={() => onChange(o.key)} style={[s.segItem, value === o.key && s.segActive]}>
          <Text style={[s.segText, value === o.key && { color: C.primary }]} numberOfLines={1}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Stat({ label, value, tone = C.text, onPress }: { label: string; value: string; tone?: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.card, { flex: 1, marginBottom: 0, padding: 12 }]}>
      <Text style={[s.sub, { fontSize: 12 }]}>{label}</Text>
      <Text style={{ fontSize: 18, fontWeight: '800', color: tone, marginTop: 4 }} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
    </Pressable>
  );
}

export function ListItem({ title, subtitle, right, rightSub, onPress, badge }: {
  title: string; subtitle?: string; right?: string; rightSub?: string; onPress?: () => void; badge?: React.ReactNode;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.item, pressed && { backgroundColor: '#F7F9FC' }]}>
      <View style={{ flex: 1, paddingRight: 8 }}>
        <Text style={s.itemTitle} numberOfLines={1}>{title}</Text>
        {subtitle ? <Text style={s.sub} numberOfLines={1}>{subtitle}</Text> : null}
        {badge ? <View style={{ marginTop: 4 }}>{badge}</View> : null}
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        {right ? <Text style={s.itemRight}>{right}</Text> : null}
        {rightSub ? <Text style={[s.sub, { fontSize: 12 }]}>{rightSub}</Text> : null}
      </View>
    </Pressable>
  );
}

export function Empty({ text }: { text: string }) {
  return <Text style={{ textAlign: 'center', color: C.sub, padding: 30 }}>{text}</Text>;
}

export function SearchBox(props: TextInputProps) {
  return <TextInput placeholder="Ara..." placeholderTextColor="#9AA3B2" style={[s.input, { marginBottom: 10 }]} clearButtonMode="while-editing" {...props} />;
}

/** Aranabilir seçim penceresi */
export function PickerModal<T>({ visible, title, items, onClose, onSelect, keyOf, labelOf, subOf, onSearch }: {
  visible: boolean; title: string; items: T[]; onClose: () => void; onSelect: (item: T) => void;
  keyOf: (i: T) => string | number; labelOf: (i: T) => string; subOf?: (i: T) => string; onSearch?: (q: string) => void;
}) {
  const [q, setQ] = useState('');
  const close = () => { setQ(''); onClose(); };
  const filtered = useMemo(() => {
    if (onSearch) return items;
    const t = q.toLocaleLowerCase('tr');
    return items.filter((i) => labelOf(i).toLocaleLowerCase('tr').includes(t) || (subOf?.(i) ?? '').toLocaleLowerCase('tr').includes(t));
  }, [items, q, onSearch, labelOf, subOf]);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close} presentationStyle="pageSheet">
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={[s.row, { padding: 14 }]}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: C.text }}>{title}</Text>
          <Btn title="Kapat" variant="ghost" small onPress={close} />
        </View>
        <View style={{ paddingHorizontal: 14 }}>
          <SearchBox value={q} autoFocus onChangeText={(t) => { setQ(t); onSearch?.(t); }} />
        </View>
        <FlatList
          data={filtered}
          keyExtractor={(i) => String(keyOf(i))}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 40 }}
          ListEmptyComponent={<Empty text="Kayıt bulunamadı" />}
          renderItem={({ item }) => (
            <ListItem title={labelOf(item)} subtitle={subOf?.(item)} onPress={() => { onSelect(item); setQ(''); }} />
          )}
        />
      </SafeAreaView>
    </Modal>
  );
}

export const s = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: C.border },
  cardTitle: { fontSize: 16, fontWeight: '800', color: C.text },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  btn: { paddingVertical: 13, paddingHorizontal: 16, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  btnText: { fontSize: 16, fontWeight: '700' },
  label: { fontSize: 13, color: C.sub, marginBottom: 4, fontWeight: '600' },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: C.text },
  text: { fontSize: 15, color: C.text },
  sub: { fontSize: 14, color: C.sub },
  footer: { padding: 12, borderTopWidth: 1, borderColor: C.border, backgroundColor: '#fff' },
  seg: { flexDirection: 'row', backgroundColor: '#E8ECF2', borderRadius: 10, padding: 3, marginBottom: 12 },
  segItem: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 8 },
  segActive: { backgroundColor: '#fff' },
  segText: { fontWeight: '700', color: C.sub, fontSize: 14 },
  item: { backgroundColor: '#fff', borderRadius: 10, padding: 12, marginBottom: 8, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: C.border },
  itemTitle: { fontSize: 16, fontWeight: '700', color: C.text },
  itemRight: { fontSize: 15, fontWeight: '800', color: C.text },
});
