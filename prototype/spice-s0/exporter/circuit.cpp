// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Stands in for `kirimaspice inspect` (K1) in the prototype S0. It writes the circuits of netlists as
// JSON, one object a line, from the lines and functions of kirimaspice's own parser:
//     circuit <netlist>...
// The devices that the solver gets cannot serve here. One line M1 of a power transistor becomes six
// of them, and the level 1 model drops the bulk. So the terminals come from the element lines.
#include "elements.hpp"
#include "netlist_text.hpp"
#include "semiconductors.hpp"

#include "kirimaspice/circuit/behavioral_lines.hpp"
#include "kirimaspice/circuit/circuit_graph.hpp"
#include "kirimaspice/circuit/subcircuit.hpp"
#include "kirimaspice/devices/current_source.hpp"
#include "kirimaspice/devices/voltage_source.hpp"
#include "kirimaspice/util/string_utils.hpp"

#include <nlohmann/json.hpp>
#include <spdlog/spdlog.h>

#include <algorithm>
#include <fstream>
#include <iostream>
#include <set>
#include <sstream>

using namespace kirimaspice;
using json = nlohmann::ordered_json;
using Tokens = std::vector<std::string>;

static std::string net(const std::string& name) {
    std::string out = name;
    std::ranges::transform(out, out.begin(), [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
    return out == "gnd" ? "0" : out;
}

static bool p_type(DeviceType type) {
    using enum DeviceType;
    static const std::set<DeviceType> types{BJT_PNP, BJT_GP_PNP, MOSFET_P, MOSFET_LEVEL3_P, JFET_P, MOSFET_BSIM3_P,
        MOSFET_BSIM4_P, MOSFET_SIC_P, GAN_HEMT_P, FINFET_P, VDMOS_P, POWER_MOSFET_P, IGBT_P, SCR_P, MESFET_P};
    return types.contains(type);
}

struct Reader {
    const SimulationConfig& config;
    const circuit::SubcircuitRegistry& registry;

    json element(const std::string& text, std::size_t line) const {
        Tokens tokens = util::split_netlist_line(text);
        const char letter = static_cast<char>(std::toupper(static_cast<unsigned char>(tokens[0][0])));
        json out{{"name", tokens[0]}, {"letter", std::string(1, letter)}, {"line", line}};
        json terminals = json::array();
        std::size_t next = 1;  // the first token behind the nodes
        const auto take = [&](std::initializer_list<const char*> names) {
            for (const char* name : names) {
                if (next < tokens.size()) terminals.push_back({{"name", name}, {"net", net(tokens[next++])}});
            }
        };
        const auto model = [&](std::size_t index) {
            next = index;
            if (index >= tokens.size()) return;
            const auto* card = config.find_model(util::to_upper_copy(tokens[index]));
            const std::string word = util::to_upper_copy(tokens[index]);
            out["p"] = card ? p_type(card->device_type) : word.starts_with("P");
        };
        const bool behavioral = circuit::behavioral_form(tokens, letter).has_value();
        switch (letter) {
            case 'D': take({"a", "k"}); model(parser::diode_model_index(tokens, config)); break;
            case 'M': {
                const auto index = parser::mosfet_model_index(tokens, config);
                take({"d", "g", "s"});
                if (index > 4) take({"b"});
                model(index);
                break;
            }
            case 'Q': {
                const auto index = parser::bjt_model_index(tokens, config);
                take({"c", "b", "e"});
                if (index > 4) take({"s"});
                model(index);
                break;
            }
            case 'J': case 'Z': take({"d", "g", "s"}); model(next); break;
            case 'E': case 'G':
                take({"+", "-"});
                if (!behavioral && !parser::read_poly_form(tokens, letter, line)) take({"c+", "c-"});
                break;
            case 'F': case 'H':
                take({"+", "-"});
                if (!behavioral && next < tokens.size()) out["controls"] = json::array({tokens[next++]});
                break;
            case 'S':
                if (parser::is_switch_line(tokens)) take({"+", "-", "c+", "c-"});
                else take({"a", "k", "g"});
                break;
            case 'W':
                take({"+", "-"});
                if (next < tokens.size()) out["controls"] = json::array({tokens[next++]});
                break;
            case 'Y': take({"1", "2", "g"}); break;
            case 'T': case 'O': take({"1+", "1-", "2+", "2-"}); break;
            case 'K': out["controls"] = Tokens(tokens.begin() + 1, tokens.end() - 1); next = tokens.size() - 1; break;
            case 'A': {
                int number = 0;
                const auto pins = parser::bridge_pins(tokens, line);
                for (const auto& side : pins) {
                    for (const auto& pin : side) terminals.push_back({{"name", std::to_string(++number)}, {"net", net(pin)}});
                }
                next = tokens.size() - 1;
                break;
            }
            case 'X': {
                const auto parts = circuit::split_instance_line(tokens);
                const auto& pins = registry.get_subcircuit(util::to_upper_copy(parts.type)).pins;
                for (std::size_t i = 0; i < parts.nodes.size(); ++i) {
                    terminals.push_back({{"name", i < pins.size() ? pins[i] : std::to_string(i)}, {"net", net(parts.nodes[i])}});
                }
                out["circuit"] = util::to_upper_copy(parts.type);
                next = 1 + parts.nodes.size();
                break;
            }
            default: take({"+", "-"});
        }
        std::string value;
        for (; next < tokens.size(); ++next) value += (value.empty() ? "" : " ") + tokens[next];
        out["value"] = value;
        out["terminals"] = terminals;
        return out;
    }
};

static json read(const std::string& path) {
    parser::NetlistParser netlist_parser;
    auto parsed = netlist_parser.parse_file(path);
    const auto& config = parsed.config;
    auto& graph = *parsed.circuit;
    const auto& registry = graph.subcircuits();
    const Reader reader{config, registry};

    const auto base = std::filesystem::path(path).parent_path();
    std::ifstream file(path);
    std::set<std::filesystem::path> included{std::filesystem::absolute(path)};
    parser::LibraryChain chain;
    std::istringstream lines(parser::preprocess_continuations(parser::preprocess_lib_sections(
        parser::preprocess_includes(parser::read_netlist_file(file, base, true), base, included), base, chain)));

    json out{{"file", std::filesystem::path(path).filename().string()}};
    json top{{"name", ""}, {"ports", json::array()}, {"elements", json::array()}};
    std::string line;
    bool body = false, control = false;
    for (std::size_t number = 1; std::getline(lines, line); ++number) {
        util::trim_inplace(line);
        if (number == 1 || line.empty() || line[0] == '*') continue;
        if (line[0] == '.') {
            const std::string word = util::to_upper_copy(util::split_netlist_line(line)[0]);
            if (word == ".IF") throw std::runtime_error("the prototype does not read .IF");
            if (word == ".SUBCKT" || word == ".ENDS") body = word == ".SUBCKT";
            if (word == ".CONTROL" || word == ".ENDC") control = word == ".CONTROL";
        } else if (!body && !control) {
            top["elements"].push_back(reader.element(line, number));
        }
    }
    out["circuits"] = json::array({top});
    for (const auto& [name, definition] : registry.get_definitions()) {
        json circuit{{"name", name}, {"ports", json::array()}, {"elements", json::array()}};
        for (const auto& pin : definition.pins) circuit["ports"].push_back(net(pin));
        for (std::size_t i = 0; i < definition.internal_netlist_lines.size(); ++i) {
            const auto& text = definition.internal_netlist_lines[i];
            if (!text.empty() && text[0] != '.' && text[0] != '*') {
                circuit["elements"].push_back(reader.element(text, definition.internal_line_numbers.at(i)));
            }
        }
        out["circuits"].push_back(circuit);
    }

    graph.expand_all_subcircuits();
    out["instances"] = json::array();
    for (const auto& instance : registry.get_instances()) {
        json nets = json::array();
        for (const auto& node : instance.connected_nodes) nets.push_back(net(node));
        out["instances"].push_back({{"path", instance.instance_name},
                                    {"circuit", util::to_upper_copy(instance.subcircuit_type)}, {"nets", nets}});
    }

    // The nets that a constant source holds against ground. A swept source or one with an AC value is an input.
    std::set<std::string> swept;
    for (const auto& sweep : config.control_sweeps.dc) swept.insert(util::to_upper_copy(sweep.sweep.source_name));
    swept.insert(util::to_upper_copy(config.dc_sweep.source_name));
    const auto names = graph.get_node_names();
    out["held"] = json::object();
    for (const auto& device : graph.get_devices()) {
        const auto* source = dynamic_cast<const devices::VoltageSource*>(device.get());
        if (!source || source->waveform() || graph.is_labelled(source->name())) continue;
        if (source->get_parameter("ac").value_or(0.0) != 0.0 || swept.contains(util::to_upper_copy(source->name()))) continue;
        const auto& nodes = source->nodes();
        if (nodes.size() < 2 || (nodes[0] == NODE_GND) == (nodes[1] == NODE_GND)) continue;
        const bool plus = nodes[1] == NODE_GND;
        out["held"][names.at(nodes[plus ? 0 : 1])] = {{"source", source->name()},
                                                       {"volts", (plus ? 1 : -1) * source->dc_value()}};
    }
    return out;
}

int main(int argc, char** argv) {
    spdlog::set_level(spdlog::level::off);
    int failed = 0;
    for (int i = 1; i < argc; ++i) {
        try {
            std::cout << read(argv[i]).dump() << "\n";
        } catch (const std::exception& error) {
            std::cerr << argv[i] << ": " << error.what() << "\n";
            failed = 1;
        }
    }
    return failed;
}
