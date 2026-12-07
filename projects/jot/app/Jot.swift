import SwiftUI

struct Note: Identifiable, Hashable {
  let id = UUID()
  var text: String
  var done = false
  var added: String
}

struct Shelf: Identifiable, Hashable {
  let id: String
  let name: String
  let symbol: String
  let tint: Color
}

let SHELVES = [
  Shelf(id: "inbox", name: "Inbox", symbol: "tray.fill", tint: .blue),
  Shelf(id: "ideas", name: "Ideas", symbol: "lightbulb.fill", tint: .yellow),
  Shelf(id: "errands", name: "Errands", symbol: "cart.fill", tint: .green),
]

let SEED: [String: [Note]] = [
  "inbox": [
    Note(text: "Call the framer about the prints", added: "9:12"),
    Note(text: "Book the room for the March offsite", added: "10:40"),
    Note(text: "Send the cut to Priya for notes", added: "11:05"),
    Note(text: "Order a second light stand", added: "11:30"),
    Note(text: "Pick the closing title font", added: "12:15"),
    Note(text: "Reply to Sam about the colour pass", done: true, added: "Yesterday"),
    Note(text: "Renew the studio insurance", done: true, added: "Monday"),
  ],
  "ideas": [
    Note(text: "A film that starts inside the app", added: "Monday"),
    Note(text: "Slow dolly across the sidebar", added: "Monday"),
  ],
  "errands": [
    Note(text: "Pick up the lens from the shop", added: "8:05"),
    Note(text: "New batteries for the keyboard", added: "Sunday"),
  ],
]

@main
struct JotApp: App {
  var body: some Scene {
    WindowGroup("Jot") {
      JotView()
        .preferredColorScheme(.dark)
    }
    .defaultSize(width: 1280, height: 800)
    .windowToolbarStyle(.unified)
  }
}

struct JotView: View {
  @State private var shelf: String? = "inbox"
  @State private var notes = SEED
  @State private var draft = ""
  @State private var fresh: UUID?
  @FocusState private var writing: Bool

  private var current: Shelf { SHELVES.first { $0.id == shelf } ?? SHELVES[0] }

  var body: some View {
    NavigationSplitView {
      List(selection: $shelf) {
        Section("Shelves") {
          ForEach(SHELVES) { item in
            Label {
              HStack {
                Text(item.name)
                Spacer()
                Text("\(notes[item.id]?.filter { !$0.done }.count ?? 0)")
                  .foregroundStyle(.secondary)
                  .monospacedDigit()
              }
            } icon: {
              Image(systemName: item.symbol).foregroundStyle(item.tint)
            }
            .tag(item.id)
            .accessibilityIdentifier("shelf-\(item.id)")
          }
        }
      }
      .navigationSplitViewColumnWidth(min: 200, ideal: 230)
    } detail: {
      VStack(spacing: 0) {
        List {
          ForEach(Binding(get: { notes[current.id] ?? [] }, set: { notes[current.id] = $0 })) { $note in
            HStack(spacing: 12) {
              Button {
                withAnimation(.snappy) { note.done.toggle() }
              } label: {
                Image(systemName: note.done ? "checkmark.circle.fill" : "circle")
                  .font(.title3)
                  .foregroundStyle(note.done ? current.tint : .secondary)
              }
              .buttonStyle(.plain)
              .accessibilityLabel(note.done ? "Done" : "Not done")
              Text(note.text)
                .strikethrough(note.done)
                .foregroundStyle(note.done ? .secondary : .primary)
              Spacer()
              Text(note.added)
                .font(.callout)
                .foregroundStyle(.tertiary)
            }
            .padding(.vertical, 6)
            .listRowBackground(
              RoundedRectangle(cornerRadius: 8)
                .fill(current.tint.opacity(fresh == note.id ? 0.18 : 0))
                .padding(.horizontal, 6)
            )
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier(fresh == note.id ? "note-new" : "note")
          }
        }
        .listStyle(.inset)
        .scrollContentBackground(.hidden)
        Divider()
        HStack(spacing: 10) {
          Image(systemName: "square.and.pencil")
            .foregroundStyle(.secondary)
          TextField("New note", text: $draft)
            .textFieldStyle(.plain)
            .font(.title3)
            .focused($writing)
            .onSubmit(add)
            .accessibilityIdentifier("draft")
          Button("Add", action: add)
            .buttonStyle(.borderedProminent)
            .tint(current.tint)
            .keyboardShortcut(.defaultAction)
            .disabled(draft.trimmingCharacters(in: .whitespaces).isEmpty)
            .accessibilityIdentifier("add")
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 14)
      }
      .navigationTitle(current.name)
      .navigationSubtitle("\(notes[current.id]?.count ?? 0) notes")
      .toolbar {
        ToolbarItem {
          Button {
            writing = true
          } label: {
            Label("New Note", systemImage: "plus")
          }
        }
      }
    }
  }

  private func add() {
    let text = draft.trimmingCharacters(in: .whitespaces)
    guard !text.isEmpty else { return }
    let note = Note(text: text, added: "Now")
    withAnimation(.snappy) {
      notes[current.id, default: []].append(note)
      fresh = note.id
    }
    draft = ""
  }
}
