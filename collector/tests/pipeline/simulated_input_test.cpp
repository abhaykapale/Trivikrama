#include "trivikrama/collector/ingress/file_reader.hpp"
#include "trivikrama/collector/ocsf/baseline_mapper.hpp"

#include <gtest/gtest.h>
#include <nlohmann/json.hpp>

#include <filesystem>
#include <fstream>
#include <string>
#include <variant>
#include <vector>

namespace trivikrama::collector {
namespace {

class SampleClock final : public ingress::IUtcClock {
  public:
    [[nodiscard]] std::string now() const override { return "2026-08-29T12:47:00Z"; }
};

TEST(SimulatedInputPipelineTest, ReadsAndMapsEveryShippedAuthenticationEvent) {
    const auto sample_path = std::filesystem::path{COLLECTOR_SAMPLE_DIR} /
                             "simulated-auth.jsonl";
    std::ifstream sample{sample_path};
    ASSERT_TRUE(sample.good());
    std::vector<nlohmann::json> expected_events;
    for (std::string line; std::getline(sample, line);) {
        ASSERT_FALSE(line.empty());
        expected_events.push_back(nlohmann::json::parse(line));
    }
    ASSERT_TRUE(sample.eof());
    ASSERT_FALSE(expected_events.empty());
    const SampleClock clock;
    ingress::FileReader reader{
        ingress::FileReaderOptions{
            "simulated_auth_input",
            sample_path,
            config::StartPosition::oldest,
            "simulator-01",
            contract::ContractProfile::maximum_encoded_event_bytes,
            64U * 1024U},
        clock};
    const ocsf::BaselineMapper mapper;

    std::size_t mapped_count = 0U;
    // Read through multiple bounded polls so fixture growth cannot silently
    // leave the tail untested or depend on a historical hard-coded row count.
    for (std::size_t poll = 0U; poll <= expected_events.size(); ++poll) {
        const auto read = reader.poll(10U);
        EXPECT_FALSE(read.has_partial_record);
        if (read.items.empty()) {
            break;
        }
        for (const auto& item : read.items) {
            ASSERT_LT(mapped_count, expected_events.size());
            ASSERT_TRUE(std::holds_alternative<ingress::RawEvent>(item));
            const auto mapped = mapper.map(std::get<ingress::RawEvent>(item));
            ASSERT_TRUE(std::holds_alternative<contract::ContractEvent>(mapped));
            const auto& event = std::get<contract::ContractEvent>(mapped);
            EXPECT_EQ(event.source.adapter_type, "file");
            EXPECT_EQ(event.source.upstream_event_id,
                      expected_events[mapped_count].at("event_id").get<std::string>());
            EXPECT_EQ(event.ocsf.at("class_uid"), 3002U);
            EXPECT_EQ(event.ocsf.at("metadata").at("version"), "1.1.0");
            ++mapped_count;
        }
    }
    EXPECT_EQ(mapped_count, expected_events.size());
}

} // namespace
} // namespace trivikrama::collector
