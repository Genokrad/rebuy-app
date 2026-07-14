import React, { useState, useEffect } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData, useFetcher, Link } from "@remix-run/react";
import {
  Page,
  Layout,
  Text,
  BlockStack,
  Banner,
  InlineStack,
  Button,
} from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { getAllProducts } from "../graphql/productsService";
import { GET_SHOP_PLAN_QUERY } from "../graphql/getShopPlan";
import {
  ACTIVATE_CART_TRANSFORM_MUTATION,
  GET_CART_TRANSFORM_FUNCTIONS_QUERY,
} from "../graphql/activateCartTransform";
import {
  createWidget,
  deleteWidget,
  updateWidget,
  getWidgetsByShop,
  cloneWidget,
  updateAllProductHandles,
  getWidgetById,
} from "../services/widgetService";
import { widgetCards } from "../data/default-data";
import {
  WidgetCards,
  WidgetsTable,
  WidgetSelectedNotification,
  WidgetEditor,
} from "../components";

type GraphQLError = {
  message: string;
  field?: string[];
};

type GraphQLResponse<T> = {
  data?: T;
  errors?: GraphQLError[];
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin } = await authenticate.admin(request);

  // Получаем план магазина
  const shopPlanResponse = await admin.graphql(GET_SHOP_PLAN_QUERY);
  const shopPlanData = await shopPlanResponse.json();
  const shopPlan = shopPlanData?.data?.shop?.plan;
  const isPlus =
    shopPlan?.displayName === "Shopify Plus" ||
    shopPlan?.partnerDevelopment === true;

  // Получаем все продукты
  const products = await getAllProducts(request);

  // Получаем все виджеты для текущего магазина
  const { session } = await authenticate.admin(request);
  const widgets = await getWidgetsByShop(session.shop);

  // Проверяем и активируем Cart Transform Function, если нужно
  let cartTransformActive = false;
  let activationError = null;
  if (isPlus) {
    try {
      // Проверяем, активирована ли функция
      const checkResponse = await admin.graphql(`
        query {
          cartTransforms(first: 1) {
            nodes {
              id
              functionId
            }
          }
        }
      `);
      const checkData = (await checkResponse.json()) as GraphQLResponse<{
        cartTransforms: {
          nodes: Array<{
            id: string;
            functionId: string;
          }>;
        };
      }>;

      if (checkData.errors?.length) {
        activationError = checkData.errors.map((e) => e.message).join(", ");
        console.error("Error checking cart transforms:", checkData.errors);
      } else {
        const existingTransforms = checkData.data?.cartTransforms?.nodes || [];

        if (existingTransforms.length === 0) {
          // Сначала получаем functionId через query
          const functionsQueryResponse = await admin.graphql(
            GET_CART_TRANSFORM_FUNCTIONS_QUERY,
          );
          const functionsQueryData =
            (await functionsQueryResponse.json()) as GraphQLResponse<{
              shopifyFunctions: {
                nodes: Array<{
                  id: string;
                  title: string;
                  apiType: string;
                }>;
              };
            }>;

          if (functionsQueryData.errors?.length) {
            activationError = functionsQueryData.errors
              .map((e) => e.message)
              .join(", ");
            console.error(
              "Error querying cart transform functions:",
              functionsQueryData.errors,
            );
          } else {
            const functions =
              functionsQueryData.data?.shopifyFunctions?.nodes || [];

            if (functions.length === 0) {
              activationError =
                "No cart transform functions found. Please ensure the function is deployed.";
              console.error("No cart transform functions found");
            } else {
              // Берем первую функцию (обычно у приложения одна Cart Transform функция)
              const targetFunction = functions[0];

              // Активируем функцию используя functionId
              const activateResponse = await admin.graphql(
                ACTIVATE_CART_TRANSFORM_MUTATION,
                {
                  variables: {
                    functionId: targetFunction.id,
                  },
                },
              );
              const activateData =
                (await activateResponse.json()) as GraphQLResponse<{
                  cartTransformCreate?: {
                    cartTransform?: {
                      id: string;
                      functionId: string;
                    };
                    userErrors?: Array<{
                      message: string;
                    }>;
                  };
                }>;

              if (activateData.errors?.length) {
                activationError = activateData.errors
                  .map((e) => e.message)
                  .join(", ");
                console.error(
                  "GraphQL errors activating cart transform:",
                  activateData.errors,
                );
              }

              const creationResult = activateData.data?.cartTransformCreate;
              const userErrors = creationResult?.userErrors;
              const createdTransform = creationResult?.cartTransform;

              if (userErrors && userErrors.length > 0) {
                activationError = userErrors.map((e) => e.message).join(", ");
                console.error("Failed to activate cart transform:", userErrors);
              } else if (createdTransform) {
                cartTransformActive = true;
              }
            }
          }
        } else {
          cartTransformActive = true;
        }
      }
    } catch (error) {
      activationError =
        error instanceof Error ? error.message : "Unknown error";
      console.error("Error checking/activating cart transform:", error);
    }
  }

  return {
    products,
    widgets,
    shopPlan: shopPlan?.displayName || "Unknown",
    isPlus,
    cartTransformActive,
    activationError,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);

  const formData = await request.formData();

  // Проверяем, это запрос на обновление handles всех продуктов
  if (formData.get("updateHandles")) {
    try {
      const { admin } = await authenticate.admin(request);
      const result = await updateAllProductHandles(admin);
      console.log("result =====>>>>>", result);
      return {
        success: true,
        handlesUpdated: true,
        updatedCount: result.updated,
        errorsCount: result.errors,
        error: null,
      };
    } catch (error) {
      console.error("Error updating product handles:", error);
      return {
        error: "Failed to update product handles",
        success: false,
        handlesUpdated: false,
      };
    }
  }

  // Проверяем, это запрос на удаление виджета
  if (formData.get("widgetId")) {
    const widgetId = formData.get("widgetId") as string;
    try {
      await deleteWidget(widgetId);
      return { success: true, deleted: true, widget: null, error: null };
    } catch (error) {
      console.error("Error deleting widget:", error);
      return { error: "Failed to delete widget", success: false, widget: null };
    }
  }

  // Проверяем, это запрос на клонирование виджета.
  // cloneAsType позволяет склонировать виджет в другой тип (например,
  // products-page -> products-page-accessories), сохранив все товары.
  const cloneWidgetId = formData.get("cloneWidgetId") as string | null;
  if (cloneWidgetId) {
    const cloneAsType = formData.get("cloneAsType") as string | null;
    const cloneName = formData.get("cloneName") as string | null;
    try {
      const widget = await cloneWidget(cloneWidgetId, {
        type: cloneAsType || undefined,
        name: cloneName || undefined,
      });
      return { success: true, cloned: true, widget, error: null };
    } catch (error) {
      console.error("Error cloning widget:", error);
      return { error: "Failed to clone widget", success: false, widget: null };
    }
  }

  // Проверяем, это обновление только типа виджета
  const updateWidgetTypeId = formData.get("updateWidgetTypeId") as string;
  if (updateWidgetTypeId) {
    const newType = formData.get("newWidgetType") as string;
    if (!newType) {
      return { error: "Missing widget type", success: false };
    }

    try {
      // Получаем текущий виджет для сохранения всех данных
      const currentWidget = await getWidgetById(updateWidgetTypeId);
      if (!currentWidget) {
        return { error: "Widget not found", success: false };
      }

      // Обновляем только тип, сохраняя остальные данные
      const widget = await updateWidget(
        updateWidgetTypeId,
        currentWidget.name,
        newType,
        currentWidget.products,
        (currentWidget as any)?.settings,
      );
      return { success: true, widget, error: null };
    } catch (error) {
      console.error("Error updating widget type:", error);
      return {
        error: "Failed to update widget type",
        success: false,
        widget: null,
      };
    }
  }

  // Проверяем, это обновление существующего виджета
  const updateWidgetId = formData.get("updateWidgetId") as string;
  if (updateWidgetId) {
    const widgetName = formData.get("widgetName") as string;
    const widgetType = formData.get("widgetType") as string;
    const allRelations = formData.get("allRelations") as string;
    const settingsStr = formData.get("settings") as string;

    if (!widgetName || !widgetType) {
      return { error: "Missing widget name or type", success: false };
    }

    try {
      let products = undefined;
      if (allRelations) {
        products = JSON.parse(allRelations);
      }

      let settings = undefined;
      if (settingsStr) {
        settings = JSON.parse(settingsStr);
      }

      const widget = await updateWidget(
        updateWidgetId,
        widgetName,
        widgetType,
        products,
        settings,
      );
      return { success: true, widget, error: null };
    } catch (error) {
      console.error("Error updating widget:", error);
      return { error: "Failed to update widget", success: false, widget: null };
    }
  }

  // Проверяем данные для создания виджета
  const widgetType = formData.get("widgetType") as string;
  const widgetName = formData.get("widgetName") as string;

  if (!widgetType || !widgetName) {
    return { error: "Missing widget type or name", success: false };
  }

  // Если указан источник — создаём виджет как копию существующего
  // (товары + настройки), но с новым именем и выбранным типом.
  const copyFromWidgetId = formData.get("copyFromWidgetId") as string | null;

  try {
    const widget = copyFromWidgetId
      ? await cloneWidget(copyFromWidgetId, {
          name: widgetName,
          type: widgetType,
        })
      : await createWidget(widgetName, widgetType, session.shop);
    return { success: true, widget, error: null };
  } catch (error) {
    console.error("Error creating widget:", error);
    return { error: "Failed to create widget", success: false, widget: null };
  }
};

export default function Index() {
  const loaderData = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const [clickedWidget, setClickedWidget] = useState<string | null>(null);
  const [currentWidgets, setCurrentWidgets] = useState<{
    id: string;
    name: string;
    type: string;
    products?: any[];
    settings?: any;
  } | null>(null);
  const [isSavingWidget, setIsSavingWidget] = useState(false);

  const handleWidgetClick = (widgetName: string, widgetType: string) => {
    setClickedWidget(widgetName);
    // Отправляем данные в action для сохранения в БД
    const formData = new FormData();
    formData.append("widgetName", widgetName);
    formData.append("widgetType", widgetType);

    fetcher.submit(formData, { method: "POST" });
  };

  const handleDeleteWidget = (widgetId: string) => {
    const formData = new FormData();
    formData.append("widgetId", widgetId);
    fetcher.submit(formData, { method: "POST" });
  };

  const handleCloneWidget = (widgetId: string, asType?: string) => {
    const formData = new FormData();
    formData.append("cloneWidgetId", widgetId);

    // Клон в другой тип: копируем товары и настройки, но меняем вёрстку.
    if (asType) {
      formData.append("cloneAsType", asType);
      const source = loaderData.widgets?.find((w) => w.id === widgetId);
      if (source) {
        formData.append("cloneName", `${source.name} (Accessories)`);
      }
    }

    fetcher.submit(formData, { method: "POST" });
  };

  const handleUpdateWidgetType = (widgetId: string, newType: string) => {
    const formData = new FormData();
    formData.append("updateWidgetTypeId", widgetId);
    formData.append("newWidgetType", newType);
    fetcher.submit(formData, { method: "POST" });
  };

  const handleEditeWidgets = (widgets: string, name: string, type: string) => {
    // Находим виджет в данных для получения products
    const widget = loaderData?.widgets?.find((w) => w.id === widgets);
    setCurrentWidgets({
      id: widgets,
      name,
      type,
      products: widget?.products,
      // прокидываем сохраненные настройки (включая slideCount в settings)
      settings: (widget as any)?.settings,
    });
  };

  const handleBackToWidgets = () => {
    setCurrentWidgets(null);
  };

  const handleSaveWidget = (
    name: string,
    value: string,
    parentProduct: any,
    allRelations: any[],
    widgetId: string,
    settings?: any,
  ) => {
    // Отправляем данные в action для обновления виджета
    const formData = new FormData();
    formData.append("updateWidgetId", widgetId);
    formData.append("widgetName", name);
    formData.append("widgetType", currentWidgets?.type || "");

    if (allRelations && allRelations.length > 0) {
      formData.append("allRelations", JSON.stringify(allRelations));
    }

    if (settings) {
      formData.append("settings", JSON.stringify(settings));
    }

    setIsSavingWidget(true);
    fetcher.submit(formData, { method: "POST" });
  };

  useEffect(() => {
    if (!isSavingWidget) {
      return;
    }

    if (fetcher.state === "idle") {
      setIsSavingWidget(false);
      const updatedWidget = (fetcher.data as any)?.widget;
      if (updatedWidget) {
        setCurrentWidgets({
          id: updatedWidget.id,
          name: updatedWidget.name,
          type: updatedWidget.type,
          products: updatedWidget.products,
          settings: (updatedWidget as any)?.settings,
        });
      }
    }
  }, [fetcher.state, fetcher.data, isSavingWidget]);
  // Обновляем текущий виджет, если его тип был изменен в таблице
  useEffect(() => {
    if (
      fetcher.state === "idle" &&
      fetcher.data &&
      (fetcher.data as any)?.widget
    ) {
      const updatedWidget = (fetcher.data as any)?.widget;
      // Используем функциональное обновление, чтобы получить актуальный currentWidgets
      setCurrentWidgets((prev) => {
        // Обновляем currentWidgets, если это тот же виджет
        if (prev && prev.id === updatedWidget.id) {
          return {
            id: updatedWidget.id,
            name: updatedWidget.name,
            type: updatedWidget.type,
            products: updatedWidget.products,
            settings: (updatedWidget as any)?.settings,
          };
        }
        return prev; // Возвращаем предыдущее состояние, если виджет не совпадает
      });
    }
  }, [fetcher.state, fetcher.data]);

  return (
    <Page>
      <TitleBar title="Sellence App" />
      <BlockStack gap="500">
        <Layout>
          <Layout.Section>
            {!currentWidgets && (
              <BlockStack gap="400">
                <InlineStack align="space-between" blockAlign="center">
                  <Text as="h1" variant="headingLg">
                    Widgets
                  </Text>
                  <Text as="p" variant="bodyMd">
                    Plan: {loaderData?.shopPlan}{" "}
                    {loaderData?.isPlus ? "✓" : "⚠"}
                  </Text>
                </InlineStack>

                {!loaderData?.isPlus && (
                  <Banner tone="warning" title="Shopify Plus Required">
                    <p>
                      Cart Transform Functions require Shopify Plus. Your
                      current plan: <strong>{loaderData?.shopPlan}</strong>.
                      Cart discounts will not be applied automatically.
                    </p>
                  </Banner>
                )}

                {loaderData?.isPlus && (
                  <Banner
                    tone={
                      loaderData?.cartTransformActive ? "success" : "warning"
                    }
                    title={
                      loaderData?.cartTransformActive
                        ? "Cart Transform Function Active !!"
                        : "Cart Transform Function Not Active"
                    }
                  >
                    {}
                    <p>
                      {loaderData?.cartTransformActive
                        ? "Your store is on Shopify Plus and Cart Transform Function is active. Discounts will be applied automatically."
                        : loaderData?.activationError
                          ? `Error activating Cart Transform Function: ${loaderData.activationError}. Please check that the function is deployed and you have the required scopes (read_cart_transforms, write_cart_transforms).`
                          : "Your store is on Shopify Plus, but Cart Transform Function is not active. Please refresh the page to activate it."}
                    </p>
                  </Banner>
                )}

                <WidgetCards
                  widgetCards={widgetCards}
                  onWidgetClick={handleWidgetClick}
                />

                {clickedWidget && (
                  <WidgetSelectedNotification
                    clickedWidget={clickedWidget}
                    fetcher={fetcher}
                  />
                )}

                {loaderData?.widgets && loaderData.widgets.length > 0 && (
                  <WidgetsTable
                    widgets={loaderData.widgets}
                    deleteWidget={handleDeleteWidget}
                    handleEditeWidgets={handleEditeWidgets}
                    onCloneWidget={handleCloneWidget}
                    onUpdateWidgetType={handleUpdateWidgetType}
                  />
                )}

                {/* Ссылка на страницу маркетов и обновление handles */}
                <BlockStack gap="200">
                  <Link to="/app/markets" style={{ textDecoration: "none" }}>
                    <Button>Просмотреть все маркеты (Markets)</Button>
                  </Link>
                  <fetcher.Form method="post">
                    <input type="hidden" name="updateHandles" value="true" />
                    <Button
                      submit
                      loading={fetcher.state === "submitting"}
                      variant="primary"
                    >
                      {"handlesUpdated" in (fetcher.data || {}) &&
                      (fetcher.data as any)?.handlesUpdated
                        ? `Обновлено: ${(fetcher.data as any).updatedCount || 0} вариантов`
                        : "Обновить handles всех товаров"}
                    </Button>
                  </fetcher.Form>
                  {"handlesUpdated" in (fetcher.data || {}) &&
                    (fetcher.data as any)?.handlesUpdated && (
                      <Banner tone="success">
                        <Text as="p">
                          Успешно обновлено{" "}
                          {(fetcher.data as any).updatedCount || 0} вариантов.
                          {((fetcher.data as any).errorsCount || 0) > 0 &&
                            ` Ошибок: ${(fetcher.data as any).errorsCount}`}
                        </Text>
                      </Banner>
                    )}
                  {fetcher.data?.error &&
                    fetcher.data.error.includes("handles") && (
                      <Banner tone="critical">
                        <Text as="p">{fetcher.data.error}</Text>
                      </Banner>
                    )}
                </BlockStack>
              </BlockStack>
            )}

            {currentWidgets && (
              <WidgetEditor
                widgetName={currentWidgets.name}
                widgetId={currentWidgets.id}
                widgetType={currentWidgets.type}
                products={loaderData?.products || []}
                existingProducts={currentWidgets.products}
                // прокидываем сохраненные настройки
                settings={(currentWidgets as any)?.settings}
                isSaving={isSavingWidget}
                onBack={handleBackToWidgets}
                onSave={handleSaveWidget}
              />
            )}
          </Layout.Section>
        </Layout>
      </BlockStack>
    </Page>
  );
}
